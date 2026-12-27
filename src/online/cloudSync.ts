/**
 * Keeps the signed-in account's progress on the server, so it is the same on every device.
 *
 *   new account    the guest became the account (first Google/Apple sign-in): its progress goes up and stays
 *   sign in        the device's guest progress is put aside; the account's progress is loaded
 *                  (an account without a save yet takes the device's progress)
 *                  Only the server's "nothing stored" counts as that: when the progress cannot be loaded, nothing of
 *                  this device is sent, and loading is tried again (also after a restart) until it works
 *   while signed in  every change is sent a few seconds later; the server joins it with what other
 *                  devices sent and answers with the result, which this device takes over
 *   other devices  the server tells an open device when another one brought something new; it also asks on every
 *                  reconnect and when the page comes back to the front
 *   app start      a signed-in device sends its progress once (changes made offline get through)
 *   first launch   signed in before there is a profile (WelcomeView): the account's profile and progress come down;
 *                  an account without one makes it next (nothing blank is ever sent)
 *   sign out       the account's progress leaves the device; the guest's comes back (or a fresh start
 *                  with the same name and look). What was not sent yet goes first
 *   reset of every player  (the server says when) the progress this device kept from before it goes, once
 */
import { online, type OnlineClient } from './OnlineClient';
import { mergeCloudSaves, normalizeCloudSave, type CloudSave } from './cloudSave';
import { fromCloud, stampBlock, toCloud } from '../profile/cloudProfile';
import { defaultProfile, normalize, profiles, usernameError, type Profile, type ProfileStore } from '../profile/ProfileStore';
import type { CivilizationId } from '../civ/CivilizationManager';
import { clearSavedGame } from '../game/savedGame';
import { loadPuzzleProgress, storePuzzleProgress, type PuzzleProgress } from '../progress/puzzleProgress';

const STASH_KEY = 'chess-civilizations.guestStash.v1';
const STAMP_KEY = 'chess-civilizations.cloudStamp.v1';
/** The form of the stored block (2: without the ranks that rise by themselves). */
const FORM = 2;
const DELAY_MS = 3000;
/** Signed in, but the account's progress has not come down yet: what is on this device is still the guest's. */
const PENDING_KEY = 'chess-civilizations.cloudPending.v1';
/** A profile reset the server has not heard of yet (offline): it goes before anything else. */
const REPLACE_KEY = 'chess-civilizations.cloudReplace.v1';
/** This device is signed in to an account (known before the server has answered, and offline). */
const SIGNED_KEY = 'chess-civilizations.signedIn.v1';
const RETRY_MS = [1000, 3000, 8000, 20_000];
/** Coming back to the page asks for news at most this often. */
const FRESH_MS = 5000;

/** What could not be written to the browser's storage (private mode): kept for this page only. */
const unsaved = new Map<string, string | null>();
const store = {
  get(key: string): string | null {
    if (unsaved.has(key)) return unsaved.get(key)!;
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
      unsaved.delete(key);
    } catch {
      unsaved.set(key, v);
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
  private changed = false;
  private synced = 0;
  private loading = false;
  /** The game takes part: the progress could not be loaded for now; the player starts over after a reset of everybody. */
  onLoadFailed: (() => void) | null = null;
  onStartedOver: (() => void) | null = null;
  /** The account's wanted name was somebody else's: it has this one for now, and may choose another once. */
  onNameGiven: ((name: string) => void) | null = null;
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
      if (e.type === 'reset') this.startOver(e.at);
      if (e.type === 'account') void this.onAccount(e.account !== null, e.name !== undefined);
      if (e.type === 'save') void this.send();
      if (e.type === 'welcome') {
        if (!this.client.account) store.set(SIGNED_KEY, null); // the sign-in ended elsewhere
        this.refresh();
      }
    });
    this.profiles.onChange(() => {
      if (!this.applying && this.client.account) this.schedule();
    });
    document.addEventListener('visibilitychange', () => {
      // leaving: the next device should find everything; coming back: another one may have been used
      if (document.visibilityState === 'visible') this.refresh();
      else if (this.changed) void this.flush();
    });
  }

  private refresh(): void {
    if (this.client.account && this.signedIn && Date.now() - this.synced > FRESH_MS) void this.send();
  }

  /** Sends what has not been sent yet (before signing out). */
  async flush(): Promise<void> {
    if (!this.changed || !this.client.account) return;
    clearTimeout(this.timer);
    while (this.sending) await new Promise((r) => setTimeout(r, 50));
    await this.send();
  }

  /** Every player was removed from the server at `at`: a profile made before that goes, with everything kept beside it.
   *  Asked once per reset, so a device with a wrong clock does not lose its new profile again and again. */
  private startOver(at: number): void {
    const before = (iso: unknown) => !(Date.parse(String(iso)) > at);
    try {
      const stash = JSON.parse(store.get(STASH_KEY) ?? 'null') as { profile?: { createdAt?: string } } | null;
      if (stash && before(stash.profile?.createdAt)) store.set(STASH_KEY, null);
    } catch {
      store.set(STASH_KEY, null);
    }
    const p = this.profiles.get();
    if (!p.onboarded || !before(p.createdAt)) return;
    clearTimeout(this.timer);
    store.set(PENDING_KEY, null);
    store.set(REPLACE_KEY, null);
    this.applying = true;
    try {
      this.profiles.reset();
      storePuzzleProgress({ solved: {} });
    } finally {
      this.applying = false;
    }
    this.changed = false;
    this.stamp = { at: 0, block: '', form: FORM };
    store.set(STAMP_KEY, null);
    this.onStartedOver?.();
    clearSavedGame(); // leaving a game under way keeps it for later: not this one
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
    store.set(SIGNED_KEY, account ? '1' : null);
    if (!this.profiles.isOnboarded()) {
      if (account) await this.loadFirst();
      return;
    }
    if (account && (signedInNow || store.get(PENDING_KEY))) return this.loadAccount();
    if (!account && was === true) return this.restoreGuest();
    // app start, already signed in; the guest became the account just now (its progress is the account's first save);
    // or the account changed (the other sign-in was connected, two accounts were joined)
    if (account) return this.send();
  }

  /** Signed in on this device: the guest's progress aside, the account's in. */
  private async loadAccount(): Promise<void> {
    const guest = () => JSON.stringify({ profile: { ...this.profiles.get(), username: name }, puzzles: loadPuzzleProgress() });
    let name = this.profiles.get().username;
    if (!store.get(PENDING_KEY)) {
      store.set(STASH_KEY, guest());
      store.set(PENDING_KEY, '1');
    }
    if (this.loading) return;
    this.loading = true;
    try {
      for (let i = 0; ; i++) {
        const r = await this.client.loadSave();
        if (!this.client.account || !store.get(PENDING_KEY)) return; // signed out meanwhile
        if (r.ok) {
          store.set(PENDING_KEY, null);
          const save = normalizeCloudSave(r.body.save);
          // an account with nothing stored yet keeps what this device has, and stores it
          if (!save) return void (await this.send());
          // the guest may have played on while the progress was on its way; its name was changed to the account's already
          name = (JSON.parse(store.get(STASH_KEY) ?? 'null') as { profile?: Profile } | null)?.profile?.username ?? name;
          store.set(STASH_KEY, guest());
          this.apply(save, true);
          // told at once: the public name (this device may have opened its session with the guest's) is the account's again
          return void (await this.send());
        }
        if (i === RETRY_MS.length) return; // the next reconnect, visit or start tries again
        if (i === 1) this.onLoadFailed?.();
        await new Promise((done) => setTimeout(done, RETRY_MS[i]));
      }
    } finally {
      this.loading = false;
    }
  }

  /** The account's profile was reset: the civilization it was made with stays for the next one (the server keeps it too). */
  civFixed = false;

  /** Signed in, as the server said last (it may not have answered yet). */
  private get signed(): boolean {
    return this.client.account ? true : !this.client.me && store.get(SIGNED_KEY) !== null;
  }

  /** Asks for the name before it is saved: an account's name is nobody else's. Null when it may be used (also when the
   *  server cannot be reached: it has the last word later), else the i18n key of what is wrong. */
  async takeName(name: string): Promise<'profile.nameTaken' | 'profile.nameTakenGuest' | 'profile.nameLater' | null> {
    if (!this.client.available) return null;
    if (this.client.account?.nameOpen) {
      if (name === this.profiles.get().username) return null;
      const r = await this.client.chooseName(name);
      if (r.ok) return null;
      if (r.error === 'name_fixed') void this.client.checkSession(); // chosen on another device meanwhile
      return r.error === 'name_taken' ? 'profile.nameTaken' : 'profile.nameLater';
    }
    return (await this.client.nameFree(name)) !== false ? null : this.client.account ? 'profile.nameTaken' : 'profile.nameTakenGuest';
  }

  /** The name belongs to the signed-in account and stays (the server keeps it too); a guest may change theirs. */
  get nameFixed(): boolean {
    if (this.client.account?.nameOpen) return false;
    const p = this.profiles.get();
    return this.signed && (p.onboarded || this.civFixed) && !usernameError(p.username);
  }

  /** A profile reset. Signed in, the account's progress starts over too (not joined back from the server). */
  async resetProfile(): Promise<void> {
    // a page that has not been online yet does not know its account; and a save on its way must not bring the old profile back
    if (this.client.available && !this.client.account) await this.client.checkSession();
    while (this.sending) await new Promise((r) => setTimeout(r, 50));
    clearTimeout(this.timer);
    this.civFixed = this.client.account !== null;
    const { civ, username } = this.profiles.get();
    this.profiles.reset(this.civFixed ? { civ, username: this.signed ? username : '' } : undefined);
    if (this.civFixed) store.set(REPLACE_KEY, '1');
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
      if (store.get(REPLACE_KEY)) {
        await this.send(true);
        if (store.get(REPLACE_KEY)) return 'failed' as const;
      }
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
    this.changed = false;
    store.set(REPLACE_KEY, null);
    if (store.get(PENDING_KEY)) {
      // the account's progress never came down: the guest's is still here
      store.set(PENDING_KEY, null);
      store.set(STASH_KEY, null);
      return;
    }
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
    this.civFixed = true; // the account has a profile: its name and civilization stay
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
    this.changed = true;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.send(), DELAY_MS);
  }

  /** Sends this device's progress and takes over the joined result. */
  async send(replace = false): Promise<void> {
    if (!this.client.account) return;
    replace ||= !!store.get(REPLACE_KEY);
    if (!replace && !this.profiles.isOnboarded()) return; // no profile yet: nothing worth sending
    if (store.get(PENDING_KEY)) return this.loadAccount(); // what is here is not the account's
    if (this.sending) {
      this.again = true;
      return;
    }
    this.sending = true;
    try {
      this.changed = false;
      const sent = this.current();
      const r = await this.client.storeSave(sent, replace);
      const save = r.ok ? normalizeCloudSave(r.body.save) : null;
      if (save && replace) store.set(REPLACE_KEY, null);
      if (!save) this.changed = true;
      else if (this.client.account) {
        // something was earned while the answer was on its way: it is kept, and goes with the next save
        const now = this.current();
        const more = JSON.stringify(now) !== JSON.stringify(sent);
        this.apply(more ? mergeCloudSaves(save, now) : save);
        const open = r.ok && r.body.nameOpen === true;
        if (open !== !!this.client.account.nameOpen) {
          this.client.noteNameOpen(open);
          if (open) this.onNameGiven?.(save.profile.username);
        }
        if (more) this.again = true;
        this.synced = Date.now();
      }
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
