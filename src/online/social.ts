/**
 * Friends and sportsmanship: what this device knows (the friend list as the server last told it, the board of the
 * opponents rated best) and keeps fresh while the menu or the friends screen is open. The same in the Unity game:
 * App/Social.cs. A signed-in player stays connected, so friends see them online and can call them to a game.
 */
import { online, type Boards, type FriendInfo, type OnlineClient, type PlayerInfo } from './OnlineClient';
import { civRank, cleanUsername, profiles, type ProfileStore } from '../profile/ProfileStore';

const MENU_EVERY = 60_000;
const SCREEN_EVERY = 20_000;
/** An unanswered call to a room is dropped after a minute. */
const INVITE_LIVES = 60_000;

export type SocialState = 'loading' | 'ready' | 'guest' | 'offline';
/** What the player shows their friends: online, online but not to be invited, or as if away. */
export type OwnStatus = 'online' | 'busy' | 'offline';
export const OWN_STATUSES: readonly OwnStatus[] = ['online', 'busy', 'offline'];
export interface FriendCall {
  matchId: string;
  tc: string;
  from: PlayerInfo;
}

export class Social {
  state: SocialState = 'loading';
  code = '';
  status: OwnStatus = 'online';
  friends: FriendInfo[] = [];
  requests: PlayerInfo[] = [];
  /** The requests this player sent, still unanswered as far as they are told. */
  sent: PlayerInfo[] = [];
  /** The sportsmanship board (null: not loaded). */
  board: Pick<Boards, 'fair' | 'me'> | null = null;
  /** Asked on this page: the button stays on "Request sent". */
  readonly asked = new Set<string>();
  /** The stars given on this page, by match. */
  readonly given = new Map<string, number>();
  /** A new friend request came in while the list was known. */
  onRequest: (from: PlayerInfo) => void = () => undefined;
  /** Requests were already waiting when the list was first read. */
  onWaiting: (from: PlayerInfo[]) => void = () => undefined;
  /** Somebody accepted this player's request. */
  onAccepted: (who: PlayerInfo) => void = () => undefined;
  private listeners = new Set<() => void>();
  private last = 0;
  private reading = false;
  private again = false;
  private invite: (FriendCall & { at: number }) | null = null;
  private sentAs = '';

  constructor(private client: OnlineClient, private store: ProfileStore) {}

  get signedIn(): boolean {
    return !!this.client.account;
  }
  get here(): number {
    return this.friends.filter((f) => f.state !== 'offline').length;
  }
  isFriend(id: string): boolean {
    return this.friends.some((f) => f.id === id);
  }
  isRequest(id: string): boolean {
    return this.requests.some((r) => r.id === id);
  }
  hasAsked(id: string): boolean {
    return this.asked.has(id) || this.sent.some((r) => r.id === id);
  }
  onChange(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** `tick` is called every second with the screen on show; `busy()`: no friend's call may open now. */
  start(): void {
    this.client.title = civRank(this.store.get()).titleId;
    this.client.on((e) => {
      if (e.type === 'friends' || e.type === 'welcome') void this.refresh();
      if (e.type === 'friend_invite') this.invite = { matchId: e.matchId, tc: e.tc, from: e.from, at: Date.now() };
      if (e.type === 'account') {
        this.friends = [];
        this.requests = [];
        this.sent = [];
        this.asked.clear();
        this.given.clear();
        this.code = '';
        this.status = 'online';
        this.statusEdits++;
        this.state = 'loading';
        void this.refresh();
        this.stay();
      }
    });
    // others see the name, portrait and rank as they are now: a change goes to the server at once
    this.store.onChange((p) => {
      const title = civRank(p).titleId;
      this.client.title = title;
      const key = [p.username, p.civ, p.avatarId, title].join('|');
      if (key === this.sentAs || !this.client.me || !this.store.isOnboarded()) return;
      this.sentAs = key;
      void this.client.nameSession(cleanUsername(p.username), p.civ, p.avatarId);
    });
  }

  /** A signed-in player keeps the connection open. */
  private stay(): void {
    if (!this.signedIn || !this.store.isOnboarded() || this.client.status !== 'idle') return;
    const p = this.store.get();
    void this.client.connect(cleanUsername(p.username), p.civ, p.avatarId);
  }

  async refresh(): Promise<void> {
    this.last = Date.now();
    if (!this.signedIn) {
      this.state = this.client.account === null ? 'guest' : this.client.status === 'unavailable' ? 'offline' : 'loading';
      return this.changed();
    }
    if (this.reading) {
      this.again = true;
      return;
    }
    this.reading = true;
    const edits = this.statusEdits;
    const r = await this.client.friends();
    this.reading = false;
    if (r.ok && this.signedIn) {
      const known = this.state === 'ready';
      const fresh = r.body.requests.filter((x) => !this.requests.some((y) => y.id === x.id));
      const yes = r.body.friends.filter((x) => this.hasAsked(x.id) && !this.isFriend(x.id));
      yes.forEach((x) => this.asked.delete(x.id));
      this.friends = r.body.friends;
      this.requests = r.body.requests;
      this.sent = r.body.sent ?? [];
      this.code = r.body.code ?? '';
      // an answer asked for before the player changed the status does not undo the change
      if (edits === this.statusEdits && !this.sending) this.status = r.body.hidden ? 'offline' : r.body.busy ? 'busy' : 'online';
      this.state = 'ready';
      if (known && fresh.length) this.onRequest(fresh[0]);
      if (!known && fresh.length) this.onWaiting(fresh);
      if (known) yes.forEach((x) => this.onAccepted(x));
    } else if (!r.ok && this.state !== 'ready') this.state = 'offline';
    this.changed();
    if (this.again) {
      this.again = false;
      void this.refresh();
    }
  }

  private sending = false;
  private statusEdits = 0;
  /** Shows the chosen status at once and tells the server; quick changes are sent one after another, the last one
   *  counts. Returns the error when the server did not take it (the status is then what friends really see). */
  async setStatus(s: OwnStatus): Promise<string | null> {
    if (!this.signedIn || s === this.status) return null;
    let known = this.status;
    this.status = s;
    this.changed();
    if (this.sending) return null;
    this.sending = true;
    const me = this.client.me?.id;
    let sent: OwnStatus;
    let error: string | null = null;
    do {
      sent = this.status;
      const r = await this.client.setPresence(sent === 'offline', sent === 'busy');
      if (r.ok) known = sent;
      else error = r.error;
    } while (!error && sent !== this.status && this.signedIn && this.client.me?.id === me);
    this.sending = false;
    this.statusEdits++;
    if (error && this.signedIn && this.client.me?.id === me) {
      this.status = known;
      this.changed();
    }
    void this.refresh();
    return error;
  }

  takeBoards(b: Boards): void {
    this.board = { fair: b.fair, me: b.me };
    this.changed();
  }
  async loadBoard(): Promise<void> {
    const b = await this.client.leaderboard();
    if (b) this.takeBoards(b);
  }

  /** Now and then the list is read again where it is shown. */
  poll(screen: string): void {
    const every = screen === 'friends' ? SCREEN_EVERY : screen === 'menu' ? MENU_EVERY : 0;
    if (every && this.signedIn && document.visibilityState === 'visible' && Date.now() - this.last > every) void this.refresh();
  }
  /** A friend's call still open, taken once. */
  takeCall(): FriendCall | null {
    const c = this.invite;
    this.invite = null;
    return c && Date.now() - c.at < INVITE_LIVES ? c : null;
  }
  get hasCall(): boolean {
    return !!this.invite;
  }

  private changed(): void {
    this.listeners.forEach((l) => l());
  }
}

/** Shared instance (started by UIManager). */
export const social = new Social(online, profiles);
