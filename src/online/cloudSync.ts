/**
 * Keeps the signed-in account's progress on the server, so it is the same on every device.
 *
 *   new account    the guest became the account (first Google/Apple sign-in): its progress goes up and stays
 *   sign in        the device's guest progress is put aside; the account's progress is loaded
 *                  (an account without a save yet takes the device's progress)
 *   while signed in  every change is sent a few seconds later; the server joins it with what other
 *                  devices sent and answers with the result, which this device takes over
 *   app start      a signed-in device sends its progress once (changes made offline get through)
 *   first launch   signed in before there is a profile (WelcomeView): the account's profile and progress come down;
 *                  an account without one makes it next (nothing blank is ever sent)
 *   sign out       the account's progress leaves the device; the guest's comes back (or a fresh start
 *                  with the same name and look)
 */
import { online, type OnlineClient } from './OnlineClient';
import { normalizeCloudSave, type CloudSave } from './cloudSave';
import { fromCloud, stampBlock, toCloud } from '../profile/cloudProfile';
import { defaultProfile, normalize, profiles, type Profile, type ProfileStore } from '../profile/ProfileStore';
import type { CivilizationId } from '../civ/CivilizationManager';
import { loadPuzzleProgress, storePuzzleProgress, type PuzzleProgress } from '../progress/puzzleProgress';

const STASH_KEY = 'chess-civilizations.guestStash.v1';
const STAMP_KEY = 'chess-civilizations.cloudStamp.v1';
/** The form of the stored block (2: without the ranks that rise by themselves). */
const FORM = 2;
const DELAY_MS = 3000;

const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, v: string | null): void {
    try {
      if (v === null) localStorage.removeItem(key);
      else localStorage.setItem(key, v);
    } catch {
      /* private mode: kept for this page only */
    }
  },
};

export class CloudSync {
  /** Whether the device was signed in when last seen (undefined before the server first answered). */
  private signedIn: boolean | undefined = undefined;
  private timer = 0;
  private applying = false;
  private sending = false;
  private again = false;
  /** When the profile block (name, civilization, looks) last changed here, and what it was. */
  private stamp: { at: number; block: string; form?: number };

  constructor(
    private client: OnlineClient,
    private profiles: ProfileStore,
  ) {
    const saved = (() => {
      try {
        return JSON.parse(store.get(STAMP_KEY) ?? 'null') as { at?: number; block?: string; form?: number } | null;
      } catch {
        return null;
      }
    })();
    this.stamp = { at: Number(saved?.at) || 0, block: typeof saved?.block === 'string' ? saved.block : '', form: saved ? saved.form : FORM };
  }

  start(): void {
    this.client.on((e) => {
      if (e.type === 'account') void this.onAccount(e.account !== null, e.name !== undefined);
    });
    this.profiles.onChange(() => {
      if (!this.applying && this.client.account) this.schedule();
    });
  }

  /** What this device would send now. */
  current(): CloudSave {
    const p = this.profiles.get() as Profile;
    const block = stampBlock(p);
    if (block !== this.stamp.block) {
      // an earlier version kept another form of it: that alone is no change
      const at = this.stamp.form === FORM ? Math.max(Date.now(), this.stamp.at + 1) : this.stamp.at;
      this.stamp = { at, block, form: FORM };
      store.set(STAMP_KEY, JSON.stringify(this.stamp));
    }
    return toCloud(p, loadPuzzleProgress(), this.stamp.at);
  }

  private async onAccount(account: boolean, signedInNow: boolean): Promise<void> {
    const was = this.signedIn;
    this.signedIn = account;
    if (!this.profiles.isOnboarded()) {
      if (account) await this.loadFirst();
      return;
    }
    if (account && signedInNow) return this.loadAccount();
    if (account && was === undefined) return this.send(); // app start, already signed in
    if (!account && was === true) return this.restoreGuest();
    // the guest became the account just now: its progress is the account's first save
    if (account && was === false) return this.send();
  }

  /** Signed in on this device: the guest's progress aside, the account's in. */
  private async loadAccount(): Promise<void> {
    const p = this.profiles.get() as Profile;
    store.set(STASH_KEY, JSON.stringify({ profile: p, puzzles: loadPuzzleProgress() }));
    const r = await this.client.loadSave();
    const save = r.ok ? normalizeCloudSave(r.body.save) : null;
    if (save) this.apply(save, true);
    // an account with nothing stored yet keeps what this device has, and stores it
    else await this.send();
  }

  /** The account's profile was reset: the civilization it was made with stays for the next one (the server keeps it too). */
  civFixed = false;

  /** A profile reset. Signed in, the account's progress starts over too (not joined back from the server). */
  async resetProfile(): Promise<void> {
    // a page that has not been online yet does not know its account; and a save on its way must not bring the old profile back
    if (this.client.available && !this.client.account) await this.client.checkSession();
    while (this.sending) await new Promise((r) => setTimeout(r, 50));
    clearTimeout(this.timer);
    this.civFixed = this.client.account !== null;
    this.profiles.reset(this.civFixed ? this.profiles.get().civ : undefined);
    void this.send(true);
  }

  /** A bought change was used: the profile goes on with the new civilization; the progress, name and portrait place stay. */
  takeCivilization(civ: CivilizationId): void {
    const save = this.current();
    const { profile } = fromCloud({ ...save, profile: { ...save.profile, civ } }, this.profiles.get() as Profile);
    this.profiles.replace(profile); // the change goes to the account like any other
    const p = this.profiles.get();
    void this.client.nameSession(p.username || 'Guest', p.civ, p.avatarId);
  }

  private first: Promise<'restored' | 'no_profile' | 'failed'> | null = null;

  /** First launch, signed in before a profile was made: takes the account's profile and progress over (restored), or
   *  finds that it has none yet (no_profile: the player makes one). There is no guest progress to put aside. */
  loadFirst(): Promise<'restored' | 'no_profile' | 'failed'> {
    this.first ??= (async () => {
      store.set(STASH_KEY, null);
      const r = await this.client.loadSave();
      if (!r.ok) return 'failed' as const;
      const save = normalizeCloudSave(r.body.save);
      this.civFixed = save !== null;
      if (save) this.apply(save, true);
      return this.profiles.isOnboarded() ? ('restored' as const) : ('no_profile' as const);
    })().finally(() => (this.first = null));
    return this.first;
  }

  private restoreGuest(): void {
    clearTimeout(this.timer);
    let back: { profile: Profile; puzzles: PuzzleProgress } | null = null;
    try {
      const raw = JSON.parse(store.get(STASH_KEY) ?? 'null') as { profile?: Profile; puzzles?: PuzzleProgress } | null;
      if (raw?.profile) back = { profile: normalize(raw.profile), puzzles: raw.puzzles ?? { solved: {} } };
    } catch {
      back = null;
    }
    if (!back) {
      // a device that signed up has no guest of its own any more: a fresh start, same name and look
      const cur = this.profiles.get() as Profile;
      const fresh = defaultProfile();
      back = {
        profile: normalize({ ...fresh, username: cur.username, civ: cur.civ, avatarId: cur.avatarId, onboarded: cur.onboarded }),
        puzzles: { solved: {} },
      };
    }
    store.set(STASH_KEY, null);
    this.applying = true;
    try {
      this.profiles.replace(back.profile);
      storePuzzleProgress(back.puzzles);
    } finally {
      this.applying = false;
    }
  }

  private apply(save: CloudSave, newAccount = false): void {
    const mine = this.current();
    // nothing new from the server: leave the profile alone (no change events, no loops)
    if (!newAccount && JSON.stringify({ ...save, updatedAt: 0 }) === JSON.stringify({ ...mine, updatedAt: 0 })) return;
    const { profile, puzzles } = fromCloud(save, this.profiles.get() as Profile, newAccount);
    this.applying = true;
    try {
      this.profiles.replace(profile);
      storePuzzleProgress(puzzles);
      this.stamp = { at: save.updatedAt, block: stampBlock(this.profiles.get() as Profile), form: FORM };
      store.set(STAMP_KEY, JSON.stringify(this.stamp));
    } finally {
      this.applying = false;
    }
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.send(), DELAY_MS);
  }

  /** Sends this device's progress and takes over the joined result. */
  async send(replace = false): Promise<void> {
    if (!this.client.account) return;
    if (!replace && !this.profiles.isOnboarded()) return; // no profile yet: nothing worth sending
    if (this.sending) {
      this.again = true;
      return;
    }
    this.sending = true;
    try {
      const r = await this.client.storeSave(this.current(), replace);
      const save = r.ok ? normalizeCloudSave(r.body.save) : null;
      if (save) this.apply(save);
    } finally {
      this.sending = false;
      if (this.again) {
        this.again = false;
        this.schedule();
      }
    }
  }
}

/** Shared instance (started by app.ts). */
export const cloud = new CloudSync(online, profiles);
