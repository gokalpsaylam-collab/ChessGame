// Keeps the signed-in account's progress on the server, so it is the same on every device
// (web: src/online/cloudSync.ts; the document: Core/CloudSave.cs).
//
//   sign up          the guest's progress goes up with the sign-up and stays on the device
//   sign in          the device's guest progress is put aside; the account's progress is loaded
//                    (an account without a save yet takes the device's progress)
//   while signed in  every change is sent a few seconds later; the server joins it with what other
//                    devices sent and answers with the result, which this device takes over
//   app start        a signed-in device sends its progress once (changes made offline get through)
//   first run        signed in before there is a profile (WelcomeScreen): the account's progress and profile
//                    come down; an account without a profile makes one next (nothing blank is ever sent)
//   sign out         the account's progress leaves the device; the guest's comes back (or a fresh
//                    start with the same name and look)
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
        const int DelayMs = 3000;

        /// <summary>Whether the device was signed in when last seen (null before the server first answered).</summary>
        static bool? signedIn;
        static bool started, applying, sending, again;
        static int timer;
        static NetClient client;

        /// <summary>Hooks the sync to the client (Net.Client calls this once).</summary>
        public static void Start(NetClient c)
        {
            if (started) return;
            started = true;
            client = c;
            client.AccountChanged += (a, name) => _ = OnAccount(a != null, name != null);
            Store.Changed += () => { if (!applying && client.Account != null) Schedule(); };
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
            if (!Store.Profile.onboarded) return;   // the first run: WelcomeScreen asks for the account's profile itself (LoadFirst)
            if (account && signedInNow) await LoadAccount();
            else if (account && was != true) await SendNow();     // app start already signed in, or this guest just became the account
            else if (!account && was == true) RestoreGuest();
            // a guest as before: nothing to do
        }

        /// <summary>Signed in on this device: the guest's progress aside, the account's in.</summary>
        static async Task LoadAccount()
        {
            PlayerPrefs.SetString(StashKey, Store.ProfileJson());
            PlayerPrefs.SetString(StashKey + ".puzzles", Json.Write(Wrap(Store.SolvedPuzzles())));
            PlayerPrefs.Save();
            Net.Rating = null;   // what comes now is the account's
            var (_, save) = await client.LoadSave();
            if (save != null)
            {
                Apply(save, true);
                // the account's rating may have come in before its save: put it back on the new profile
                if (Net.Rating != null) Net.SyncRating(Net.Rating);
            }
            else await SendNow();   // an account with nothing stored yet keeps what this device has
        }

        /// <summary>The account's profile was reset: the civilization it was made with stays for the next one (the server keeps it too).</summary>
        public static bool CivFixed;

        /// <summary>A profile reset, then the screen it goes on with. An account's progress starts over on the server too.</summary>
        public static async void ResetProfile(Boot app)
        {
            // a game that has not been online yet does not know its account; and a save on its way must not bring the old profile back
            if (Net.Configured && Net.Client.Account == null) await Net.Client.CheckSession();
            while (sending) await Task.Delay(50);
            timer++;
            CivFixed = Net.Configured && Net.Client.Account != null;
            Store.ResetProfile(CivFixed);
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
            PlayerPrefs.DeleteKey(StashKey);
            PlayerPrefs.DeleteKey(StashKey + ".puzzles");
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
            PlayerPrefs.DeleteKey(StashKey);
            PlayerPrefs.DeleteKey(StashKey + ".puzzles");
            applying = true;
            try { Store.Replace(back, puzzles); }
            finally { applying = false; }
        }

        static void Apply(Dictionary<string, object> save, bool newAccount = false)
        {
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
            int mine = ++timer;
            await Task.Delay(DelayMs);
            if (mine == timer) await SendNow();
        }

        /// <summary>Sends this device's progress and takes over the joined result.</summary>
        public static async void Send(bool replace) => await SendNow(replace);

        static async Task SendNow(bool replace = false)
        {
            if (client?.Account == null) return;
            if (!replace && !Store.Profile.onboarded) return;   // no profile yet: nothing worth sending
            if (sending) { again = true; return; }
            sending = true;
            try
            {
                var (_, save) = await client.StoreSave(Current(), replace);
                if (save != null) Apply(save);
            }
            finally
            {
                sending = false;
                if (again) { again = false; Schedule(); }
            }
        }

    }
}
