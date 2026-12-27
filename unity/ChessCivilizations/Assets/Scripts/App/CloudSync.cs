// Keeps the signed-in account's progress on the server, so it is the same on every device
// (web: src/online/cloudSync.ts; the document: Core/CloudSave.cs).
//
//   sign up          the guest's progress goes up with the sign-up and stays on the device
//   sign in          the device's guest progress is put aside; the account's progress is loaded
//                    (an account without a save yet takes the device's progress). Only the server's "nothing
//                    stored" counts as that: when the progress cannot be loaded, nothing of this device is
//                    sent, and loading is tried again (also after a restart) until it works
//   while signed in  every change is sent a few seconds later; the server joins it with what other
//                    devices sent and answers with the result, which this device takes over
//   other devices    the server tells an open device when another one brought something new; it also asks on
//                    every reconnect and when the app comes back to the front
//   app start        a signed-in device sends its progress once (changes made offline get through)
//   first run        signed in before there is a profile (WelcomeScreen): the account's progress and profile
//                    come down; an account without a profile makes one next (nothing blank is ever sent)
//   sign out         the account's progress leaves the device; the guest's comes back (or a fresh
//                    start with the same name and look). What was not sent yet goes first (Flush)
//   reset of every player  (the server says when) the progress this device kept from before it goes, once
using System.Collections.Generic;
using System.Threading.Tasks;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public static class CloudSync
    {
        const string StashKey = "chess-civilizations.guestStash.v1";
        const string StampKey = "chess-civilizations.cloudStamp.v1";
        /// <summary>Signed in, but the account's progress has not come down yet: what is on this device is still the guest's.</summary>
        const string PendingKey = "chess-civilizations.cloudPending.v1";
        /// <summary>A profile reset the server has not heard of yet (offline): it goes before anything else.</summary>
        const string ReplaceKey = "chess-civilizations.cloudReplace.v1";
        /// <summary>This device is signed in to an account (known before the server has answered, and offline).</summary>
        const string SignedKey = "chess-civilizations.signedIn.v1";
        const int DelayMs = 3000;
        static readonly int[] RetryMs = { 1000, 3000, 8000, 20000 };
        /// <summary>Coming back to the app asks for news at most this often.</summary>
        const long FreshMs = 5000;

        /// <summary>Whether the device was signed in when last seen (null before the server first answered).</summary>
        static bool? signedIn;
        static bool started, applying, sending, again, changed, loading;
        static long synced;
        static int timer;
        static NetClient client;

        /// <summary>Hooks the sync to the client (Net.Client calls this once).</summary>
        public static void Start(NetClient c)
        {
            if (started) return;
            started = true;
            client = c;
            bool was = Has(SignedKey);
            client.AccountChanged += (a, name) =>
            {
                _ = OnAccount(a != null, name != null);
                // an open profile closes (or opens) its name with the account
                if (was != (was = a != null)) Object.FindFirstObjectByType<Boot>()?.Refresh();
            };
            client.PlayersReset += StartOver;
            client.SaveChanged += () => _ = SendNow();
            client.Welcome += (_, __, ___, ____) =>
            {
                if (client.Account == null) Mark(SignedKey, false);   // the sign-in ended elsewhere
                Refresh();
            };
            Store.Changed += () => { if (!applying && client.Account != null) Schedule(); };
        }

        static bool Has(string key) => PlayerPrefs.HasKey(key);
        static void Mark(string key, bool on)
        {
            if (on) PlayerPrefs.SetString(key, "1"); else PlayerPrefs.DeleteKey(key);
            PlayerPrefs.Save();
        }

        static void Refresh()
        {
            if (client?.Account != null && signedIn == true && Now - synced > FreshMs) _ = SendNow();
        }

        /// <summary>Leaving the app: the next device should find everything. Coming back: another one may have been used.</summary>
        public static void OnPause(bool paused)
        {
            if (!paused) Refresh();
            else if (changed) _ = Flush();
        }

        /// <summary>Sends what has not been sent yet (before signing out).</summary>
        public static async Task Flush()
        {
            if (!changed || client?.Account == null) return;
            timer++;
            while (sending) await Task.Delay(50);
            await SendNow();
        }

        /// <summary>Every player was removed from the server at `at`: a profile made before that goes, with everything kept
        /// beside it. Asked once per reset, so a device with a wrong clock does not lose its new profile again and again.</summary>
        static void StartOver(long at)
        {
            bool Before(string iso) => !System.DateTimeOffset.TryParse(iso, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal, out var t) || t.ToUnixTimeMilliseconds() <= at;
            if (Has(StashKey) && Before(Store.ProfileFromJson(PlayerPrefs.GetString(StashKey))?.createdAt)) DropStash();
            if (!Store.Profile.onboarded || !Before(Store.Profile.createdAt)) return;
            timer++;
            changed = false;
            foreach (var key in new[] { PendingKey, ReplaceKey, StampKey + ".at", StampKey + ".block", StampKey + ".block2" }) PlayerPrefs.DeleteKey(key);
            applying = true;
            try
            {
                Store.Replace(new Profile(), new Dictionary<string, bool>());
                Store.ResetProfile(false);
            }
            finally { applying = false; }
            var app = Object.FindFirstObjectByType<Boot>();
            app?.Show(Net.Configured ? ScreenId.Welcome : ScreenId.Onboarding);
            Store.ClearGame();
            app?.Toast(Lang.T("The game started anew for everybody. Sign in or play as a guest to make your profile."));
        }

        static void DropStash()
        {
            PlayerPrefs.DeleteKey(StashKey);
            PlayerPrefs.DeleteKey(StashKey + ".puzzles");
        }

        static long Now => System.DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

        /// <summary>What this device would send now. The profile block's time is when it last changed here.</summary>
        public static Dictionary<string, object> Current()
        {
            var block = CloudSave.StampBlock(Store.Profile);
            long at = long.TryParse(PlayerPrefs.GetString(StampKey + ".at", "0"), out var t) ? t : 0;
            if (block != PlayerPrefs.GetString(StampKey + ".block2", ""))
            {
                // an earlier version kept another form of it: that alone is no change
                if (!PlayerPrefs.HasKey(StampKey + ".block") || PlayerPrefs.HasKey(StampKey + ".block2")) at = System.Math.Max(Now, at + 1);
                PlayerPrefs.SetString(StampKey + ".at", at.ToString());
                PlayerPrefs.SetString(StampKey + ".block2", block);
                PlayerPrefs.Save();
            }
            return CloudSave.ToCloud(Store.Profile, Store.SolvedPuzzles(), at);
        }

        static async Task OnAccount(bool account, bool signedInNow)
        {
            var was = signedIn;
            signedIn = account;
            Mark(SignedKey, account);
            if (!Store.Profile.onboarded) return;   // the first run: WelcomeScreen asks for the account's profile itself (LoadFirst)
            if (account && (signedInNow || Has(PendingKey))) await LoadAccount();
            else if (!account && was == true) RestoreGuest();
            // app start already signed in; this guest just became the account; or the account changed (the other sign-in
            // was connected, two accounts were joined)
            else if (account) await SendNow();
            // a guest as before: nothing to do
        }

        /// <summary>Signed in on this device: the guest's progress aside, the account's in.</summary>
        static async Task LoadAccount()
        {
            if (!Has(PendingKey))
            {
                Stash(Store.Profile.username);
                Mark(PendingKey, true);
                Net.Rating = null;   // what comes now is the account's
            }
            if (loading) return;
            loading = true;
            try
            {
                for (int i = 0; ; i++)
                {
                    var (r, save) = await client.LoadSave();
                    if (client.Account == null || !Has(PendingKey)) return;   // signed out meanwhile
                    if (r.Ok)
                    {
                        Mark(PendingKey, false);
                        if (save != null)
                        {
                            // the guest may have played on while the progress was on its way; its name was changed to the account's already
                            Stash(Store.ProfileFromJson(PlayerPrefs.GetString(StashKey))?.username ?? Store.Profile.username);
                            Apply(save, true);
                            // the account's rating may have come in before its save: put it back on the new profile
                            if (Net.Rating != null) Net.SyncRating(Net.Rating);
                        }
                        // an account with nothing stored yet keeps what this device has, and stores it; and the public name
                        // (this device may have opened its session with the guest's) is the account's again
                        await SendNow();
                        return;
                    }
                    if (i == RetryMs.Length) return;   // the next reconnect, return or start tries again
                    if (i == 1) Object.FindFirstObjectByType<Boot>()?.Toast(Lang.T("Your account's progress could not be loaded yet. It comes as soon as the connection is back."));
                    await Task.Delay(RetryMs[i]);
                }
            }
            finally { loading = false; }
        }

        /// <summary>Puts the guest's profile and puzzles aside, under the guest's own name.</summary>
        static void Stash(string name)
        {
            var guest = Store.ProfileFromJson(Store.ProfileJson());
            guest.username = name;
            PlayerPrefs.SetString(StashKey, JsonUtility.ToJson(guest));
            PlayerPrefs.SetString(StashKey + ".puzzles", Json.Write(Wrap(Store.SolvedPuzzles())));
            PlayerPrefs.Save();
        }

        /// <summary>The account's profile was reset: the civilization it was made with stays for the next one (the server keeps it too).</summary>
        public static bool CivFixed;

        public const string NameTaken = "This name is taken. Pick another one.";
        public const string NameGiven = "The name you wanted was taken. For now you are “{0}”; you can change it once in your profile.";
        /// <summary>The account's wanted name was somebody else's: it may choose another once.</summary>
        public static bool NameOpen => Net.Configured && Net.Client.Account?.NameOpen == true;

        /// <summary>Asks for the name before it is saved: an account's name is nobody else's. Null when it may be used (also
        /// when the server cannot be reached: it has the last word later), else what is wrong with it.</summary>
        public static async Task<string> TakeName(string name)
        {
            if (!Net.Configured) return null;
            var c = Net.Client;
            if (NameOpen)
            {
                if (name == Store.Profile.username) return null;
                var r = await c.ChooseName(name);
                if (r.Ok) return null;
                if (r.Error == "name_fixed") _ = c.CheckSession();   // chosen on another device meanwhile
                return r.Error == "name_taken" ? NameTaken : "The name could not be changed just now. Check your connection and try again.";
            }
            return await c.NameFree(name) == false ? NameTaken : null;
        }

        /// <summary>The name belongs to the signed-in account and stays (the server keeps it too); a guest may change theirs.</summary>
        public static bool NameFixed => Net.Configured && !NameOpen && (Net.Client.Account != null || (Net.Client.Me == null && Has(SignedKey)))
            && (Store.Profile.onboarded || CivFixed) && Store.Profile.DisplayName.Length >= 2 && ScreenBase.NameError(Store.Profile.DisplayName) == null;

        /// <summary>A profile reset, then the screen it goes on with. An account's progress starts over on the server too.</summary>
        public static async void ResetProfile(Boot app)
        {
            // a game that has not been online yet does not know its account; and a save on its way must not bring the old profile back
            if (Net.Configured && Net.Client.Account == null) await Net.Client.CheckSession();
            while (sending) await Task.Delay(50);
            timer++;
            CivFixed = Net.Configured && Net.Client.Account != null;
            Store.ResetProfile(CivFixed);
            if (CivFixed) Mark(ReplaceKey, true);
            Send(replace: true);
            // signed in: straight to the form (the sign-in screen would load the old profile back while the reset is being sent)
            app.Show(CivFixed ? ScreenId.Onboarding : Boot.FirstScreen);
        }

        /// <summary>A bought change was used: the profile goes on with the new civilization; the progress, name and portrait
        /// place stay (the profile's own normalizing puts civilization looks right).</summary>
        public static void TakeCivilization(Civ civ)
        {
            var save = Current();
            Json.Obj(save, "profile")["civ"] = Catalog.Get(civ).Key;
            var (profile, puzzles) = CloudSave.FromCloud(save, Store.Profile);
            Store.Replace(profile, puzzles);
            Store.SaveProfile();   // the change goes to the account like any other
            Net.NameSession();
        }

        public enum First { Restored, NoProfile, Failed }

        /// <summary>First run, signed in before a profile was made: takes the account's profile and progress over
        /// (Restored), or finds that the account has none yet (NoProfile: the player makes one). There is no guest
        /// progress to put aside.</summary>
        public static async Task<First> LoadFirst()
        {
            DropStash();
            if (Has(ReplaceKey))
            {
                await SendNow(true);
                if (Has(ReplaceKey)) return First.Failed;
            }
            var (r, save) = await client.LoadSave();
            if (!r.Ok) return First.Failed;
            CivFixed = save != null;
            if (save == null) return First.NoProfile;
            Apply(save, true);
            if (Net.Rating != null) Net.SyncRating(Net.Rating);
            return Store.Profile.onboarded ? First.Restored : First.NoProfile;
        }

        static Dictionary<string, object> Wrap(Dictionary<string, bool> d)
        {
            var o = new Dictionary<string, object>();
            foreach (var kv in d) o[kv.Key] = kv.Value;
            return o;
        }

        static void RestoreGuest()
        {
            timer++;
            changed = false;
            Mark(ReplaceKey, false);
            if (Has(PendingKey))
            {
                // the account's progress never came down: the guest's is still here, only its name was changed
                var guest = Store.ProfileFromJson(PlayerPrefs.GetString(StashKey, "{}"))?.username;
                Mark(PendingKey, false);
                DropStash();
                if (string.IsNullOrEmpty(guest)) return;
                applying = true;
                try { Store.Profile.username = guest; Store.SaveProfile(); }
                finally { applying = false; }
                return;
            }
            var back = PlayerPrefs.HasKey(StashKey) ? Store.ProfileFromJson(PlayerPrefs.GetString(StashKey)) : null;
            var puzzles = new Dictionary<string, bool>();
            if (back != null)
            {
                try
                {
                    if (Json.Parse(PlayerPrefs.GetString(StashKey + ".puzzles", "{}")) is Dictionary<string, object> d)
                        foreach (var kv in d) if (kv.Value is bool b) puzzles[kv.Key] = b;
                }
                catch { }
            }
            else
            {
                // a device that signed up has no guest of its own any more: a fresh start, same name and look
                var cur = Store.Profile;
                back = new Profile { username = cur.username, civ = cur.civ, avatar = cur.avatar, onboarded = cur.onboarded };
            }
            DropStash();
            applying = true;
            try { Store.Replace(back, puzzles); }
            finally { applying = false; }
        }

        static void Apply(Dictionary<string, object> save, bool newAccount = false)
        {
            CivFixed = true;   // the account has a profile: its name and civilization stay
            // nothing new from the server: leave the profile alone (no change events, no loops)
            if (!newAccount && CloudSave.SameContent(save, Current())) return;
            var (profile, puzzles) = CloudSave.FromCloud(save, Store.Profile, newAccount);
            applying = true;
            try
            {
                Store.Replace(profile, puzzles);
                PlayerPrefs.SetString(StampKey + ".at", Json.Long(save, "updatedAt").ToString());
                PlayerPrefs.SetString(StampKey + ".block2", CloudSave.StampBlock(Store.Profile));
                PlayerPrefs.Save();
            }
            finally { applying = false; }
            Object.FindFirstObjectByType<Boot>()?.Refresh();
        }

        static async void Schedule()
        {
            changed = true;
            int mine = ++timer;
            await Task.Delay(DelayMs);
            if (mine == timer) await SendNow();
        }

        /// <summary>Sends this device's progress and takes over the joined result.</summary>
        public static async void Send(bool replace) => await SendNow(replace);

        static async Task SendNow(bool replace = false)
        {
            if (client?.Account == null) return;
            replace |= Has(ReplaceKey);
            if (!replace && !Store.Profile.onboarded) return;   // no profile yet: nothing worth sending
            if (Has(PendingKey)) { if (!loading) await LoadAccount(); return; }   // what is here is not the account's
            if (sending) { again = true; return; }
            sending = true;
            try
            {
                changed = false;
                var (r, save) = await client.StoreSave(Current(), replace);
                if (save == null) changed = true;
                else
                {
                    if (replace) Mark(ReplaceKey, false);
                    // something was earned while the answer was on its way: that goes up first, the joined result comes with it
                    if (changed) again = true;
                    else if (client.Account != null)
                    {
                        Apply(save);
                        bool open = Json.Bool(r.Body, "nameOpen"), given = open && !client.Account.NameOpen;
                        client.Account.NameOpen = open;
                        if (given)
                        {
                            var app = Object.FindFirstObjectByType<Boot>();
                            app?.Refresh();
                            app?.Toast(Lang.F(NameGiven, Store.Profile.DisplayName));
                        }
                    }
                    synced = Now;
                }
            }
            finally
            {
                sending = false;
                if (again) { again = false; Schedule(); }
            }
        }

    }
}
