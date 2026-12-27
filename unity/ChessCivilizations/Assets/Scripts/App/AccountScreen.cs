// Account window (web: src/ui/AccountView.ts) – three tabs:
//  • Account: sign in with Google or Apple (the provider's page in the system browser; the screen asks the
//    server every 2 s until the player is back), how the account signs in and its e-mail address,
//    sign out here / everywhere, data export, deleting the account or the guest record (after a question);
//  • Game archive: finished online games, newest first; one opens on a board with step buttons, the game analysis (and the
//    arrow keys), PGN to the clipboard, block and report;
//  • Blocked: the blocked players, with Unblock.
// Nothing typed here: the provider handles the password. E-mail addresses are never logged.
using System.Collections.Generic;
using System.Text;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class AccountScreen : ScreenBase
    {
        public enum Tab { Account, Games, Blocked }
        /// <summary>The tab the screen opens on (the lobby's "sign up" button opens Account).</summary>
        public static Tab OpenTab = Tab.Account;
        /// <summary>Where Back leads.</summary>
        public static ScreenId BackTo = ScreenId.Profile;
        /// <summary>A finished online game to open straight on its report step (the result window's "Report or block").</summary>
        public static string ReportMatch;

        enum GamesAt { List, Game, Report }

        const float W = 1500, BodyH = 698;
        static readonly string[] Reasons = { "cheating", "abuse", "name", "other" };

        Tab tab;
        SignInFlow flow;
        static readonly string[] AccessNotes = {
            "Sign in to play Ranked",
            "Sync your progress across devices",
            "Guest access to rooms and leaderboards",
            "Play offline without an account",
        };
        bool busy;
        string error;
        NetClient net;

        // archive
        GamesAt gamesAt = GamesAt.List;
        List<ArchivedGame> games = new List<ArchivedGame>();
        bool gamesLoaded, gamesMore;
        ArchivedGame game;
        int ply;
        List<ChessBoard> positions;
        List<PlayedMove> played;
        BoardView view;
        Text plyLabel, movesText;
        string reportReason = "cheating";
        bool reportBlock = true;
        // blocked
        List<BlockedPlayer> blocked;

        public override void Build()
        {
            tab = OpenTab;
            OpenTab = Tab.Account;
            if (Net.Configured)
            {
                net = Net.Client;
                flow = new SignInFlow(net, SignInEnded);
                net.AccountChanged += OnAccount;
                net.StatusChanged += OnStatus;
                Net.Connect();
                LoadProviders();
            }
            Paint();
            if (ReportMatch != null && net != null)
            {
                // from a game's result window: that game, on the report step (reason, block too)
                var id = ReportMatch; ReportMatch = null;
                tab = Tab.Games;
                OpenId(id, true);
                return;
            }
            ReportMatch = null;
            if (tab != Tab.Account) Load();
        }

        public override void Leave()
        {
            flow?.Close();
            if (net == null) return;
            net.AccountChanged -= OnAccount;
            net.StatusChanged -= OnStatus;
        }

        public override bool OnEscape()
        {
            if (tab == Tab.Games && gamesAt != GamesAt.List) { gamesAt = gamesAt == GamesAt.Report ? GamesAt.Game : GamesAt.List; Paint(); if (gamesAt == GamesAt.List && !gamesLoaded) Load(); return true; }
            if (tab == Tab.Account && flow?.Pending == true) { flow.Cancel(); Paint(); return true; }
            app.Show(BackTo);
            return true;
        }

        void OnAccount(AccountInfo a, string name)
        {
            // another player on this device now: their games and blocks are someone else's
            gamesLoaded = false; games.Clear(); blocked = null; gamesAt = GamesAt.List;
            if (!string.IsNullOrEmpty(name) && Store.Profile.DisplayName != name)
            {
                Store.Profile.username = name;
                Store.SaveProfile();
            }
            Paint();
        }

        void OnStatus(NetStatus s) { if (!busy) Paint(); }

        public override void Tick()
        {
            flow?.Tick();
            if (tab == Tab.Games && gamesAt == GamesAt.Game && positions != null)
            {
                if (Input.GetKeyDown(KeyCode.LeftArrow)) Show(ply - 1);
                else if (Input.GetKeyDown(KeyCode.RightArrow)) Show(ply + 1);
                else if (Input.GetKeyDown(KeyCode.Home)) Show(0);
                else if (Input.GetKeyDown(KeyCode.End)) Show(positions.Count - 1);
            }
        }

        // ───────────────────────── painting ─────────────────────────

        void Paint()
        {
            Ui.Clear(root);
            plyLabel = null; movesText = null; view = null;
            if (Compact) { PaintUpright(); return; }
            var f = Win.Build(root, Lang.T("Account"), Lang.T("Online identity"), Lang.T("Account"), () => app.Show(ScreenId.Menu), W);
            int t = (int)tab;
            Win.Toggle(f.Aside, new[] { Lang.T("Account"), Lang.T("Game archive"), Lang.T("Blocked") }, t, i =>
            {
                if (busy) return;
                tab = (Tab)i; error = null;
                Paint();
                Load();
            }, 210, 54);

            var acc = net?.Account;
            if (acc != null) Win.Status(f, Lang.T("Signed in"), Store.Profile.DisplayName);
            else Win.Status(f, Lang.T("Playing as a guest"), Lang.T("Sign in with Google or Apple to keep your progress and rating on every device"));
            Win.Actions(f, (Lang.T("Back"), false, () => app.Show(BackTo)));

            if (!Net.Configured)
            {
                Centre(f.Body, Lang.T("Online play is off"), Lang.T("Online play is unavailable. Check your connection and try again."));
                return;
            }
            if (tab == Tab.Account) AccountTab(f.Body, acc);
            else if (tab == Tab.Games) GamesTab(f.Body);
            else BlockedTab(f.Body);
        }

        void Centre(RectTransform body, string title, string sub)
        {
            var t = Ui.Label(body, "Title", title, Theme.Display, 34, Win.Ivory, TextAnchor.MiddleCenter);
            t.rectTransform.At(0, 30, W - 200, 50);
            var s = Ui.Label(body, "Sub", sub, Theme.Name, 21, Win.Muted, TextAnchor.MiddleCenter);
            s.rectTransform.At(0, -24, W - 200, 60);
        }

        Image Card(RectTransform body, string name, float x, float y, float w, float h, string title)
        {
            var well = Win.Well(body, name);
            well.rectTransform.At(x, y, w, h, 0, 1);
            var head = Ui.Label(well.transform, "Head", Ui.Spaced(Lang.Upper(title), 1), Theme.Display, 22, Win.Ivory, TextAnchor.MiddleLeft);
            head.rectTransform.At(26, -18, w - 52, 34, 0, 1);
            return well;
        }

        Text Para(Transform parent, string name, string text, float x, float y, float w, float h, int size = 20, Color? color = null, FontStyle style = FontStyle.Normal)
        {
            var l = Ui.Label(parent, name, text, Theme.Name, size, color ?? Win.Text, TextAnchor.UpperLeft, style);
            l.rectTransform.At(x, y, w, h, 0, 1);
            l.horizontalOverflow = HorizontalWrapMode.Wrap;
            l.lineSpacing = 0.9f;
            return l;
        }

        void ErrorLine(Transform parent, float x, float y, float w)
        {
            if (string.IsNullOrEmpty(error)) return;
            Para(parent, "Error", error, x, y, w, 52, 19, Theme.Danger, FontStyle.Bold);
        }

        Button Plate(Transform parent, string name, string label, bool gold, UnityEngine.Events.UnityAction act, float x, float y, float w, float h = 54, int size = 16)
        {
            var b = Win.Plate(parent, name, label, gold, act, size);
            b.GetComponent<RectTransform>().At(x, y, w, h, 0, 1);
            b.interactable = !busy;
            return b;
        }

        // ───────────────────────── account tab ─────────────────────────

        const string SsoLead = "Sign in for Ranked and cloud saves. As a guest you can create, join or watch a game and view the leaderboards.";
        const string SsoNote = "Already signed in on another device? Choose the same account here and that progress comes to this device.";
        const string Consent = "By continuing you accept the terms of use, confirm you have read the privacy policy and that you are at least 13 or have a parent's permission.";

        void AccountTab(RectTransform body, AccountInfo acc)
        {
            float lw = 800, rx = 44 + lw + 30, rw = W - rx - 44;
            if (acc == null)
            {
                var c = Card(body, "SignIn", 44, -30, lw, BodyH - 60, Lang.T("Sign in"));
                Para(c.transform, "Lead", Lang.T(SsoLead), 26, -64, lw - 52, 66);
                float y = -150;
                if (flow.Pending)
                {
                    flow.WaitBox(c.transform, 26, y, lw - 52, 150, 20, Paint);
                    y -= 168;
                }
                else
                {
                    foreach (var p in SignInAvailability.Methods) { flow.Plate(c.transform, p, 26, y, lw - 52, 64, 21, !busy, SignIn); y -= 80; }
                    var status = flow.Status();
                    if (status != null)
                    {
                        Para(c.transform, "Availability", status, 26, y, lw - 250, 60, 18, flow.Providers == null ? Win.Muted : Theme.Danger);
                        if (flow.Providers != null) Plate(c.transform, "Retry", Lang.T("Try again"), false, LoadProviders, lw - 208, y, 182, 54, 15);
                        y -= 68;
                    }
                    else if (NameNoteText is string note) { GoldNote(c.transform, "NameNote", note, 26, y, lw - 52, 66, 19); y -= 74; }
                }
                ErrorLine(c.transform, 26, y - 4, lw - 52);
                Para(c.transform, "Consent", Lang.T(Consent), 26, -470, lw - 52, 50, 16, Win.Muted, FontStyle.Italic);
                Para(c.transform, "Note", Lang.T(SsoNote), 26, -530, lw - 52, 60, 17, Win.Muted, FontStyle.Italic);

                var why = Card(body, "Access", rx, -30, rw, BodyH - 60, Lang.T("Game access"));
                for (int i = 0; i < AccessNotes.Length; i++) Para(why.transform, "Access" + i, "✓  " + Lang.T(AccessNotes[i]), 26, -66 - i * 40, rw - 52, 36, 18);
                Plate(why.transform, "Export", Lang.T("Download my data"), false, Export, 26, -252, rw - 52);
                Plate(why.transform, "DelGuest", Lang.T("Delete my guest record on the server"), false, () =>
                    app.Confirm(Lang.T("Delete your guest record (name, games, rating) from the server? An unused civilization change is lost. This device starts as a new guest."), Lang.T("Delete"), DeleteGuest), 26, -318, rw - 52, 54, 14);
                // privacy, support, terms: one size, one column
                Plate(why.transform, "Privacy", Lang.T("Privacy policy"), false, () => app.OpenLegal(LegalPage.Privacy), 26, -384, rw - 52, 54, 14);
                Plate(why.transform, "Support", Lang.T("Support and contact"), false, () => app.OpenLegal(LegalPage.Support), 26, -448, rw - 52, 54, 14);
                Plate(why.transform, "Terms", Lang.T("Terms of use"), false, () => app.OpenLegal(LegalPage.Terms), 26, -512, rw - 52, 54, 14);
                return;
            }
            var mine = Card(body, "Yours", 44, -30, lw, BodyH - 60, Lang.T("Your account"));
            // both ways in, each with its address or the button that connects it
            for (int i = 0; i < 2; i++) Method(mine.transform, i, SignInAvailability.Methods[i], acc, lw);
            Fact(mine.transform, 2, Lang.T("Member since"), SinceText(acc), lw);
            float my = -316;
            if (flow.Pending) { flow.WaitBox(mine.transform, 26, my, lw - 52, 150, 20, Paint); my -= 164; }
            else if (acc.NameOpen) { GoldNote(mine.transform, "NameGiven", Lang.F(CloudSync.NameGiven, Store.Profile.DisplayName), 26, my, lw - 52, 66, 19); my -= 80; }
            else if (acc.Methods.Count < 2) { ConnectNote(mine.transform, acc, 26, my, lw - 52, 66, 19); my -= 80; }
            Para(mine.transform, "Own", Lang.T("Your progress is saved to your account and comes with you to every device.") + " " + Lang.T("Your password and sign-in security are managed by your Google or Apple account."), 26, my, lw - 52, 72, 18, Win.Muted, FontStyle.Italic);
            ErrorLine(mine.transform, 26, my - 84, lw - 52);

            var dev = Card(body, "Devices", rx, -30, rw, BodyH - 60, Lang.T("Devices and data"));
            Plate(dev.transform, "Logout", Lang.T("Sign out on this device"), false, () => app.Confirm(Lang.T(LogoutQuestion), Lang.T("Sign out"), () => Logout(false)), 26, -70, rw - 52);
            Plate(dev.transform, "LogoutAll", Lang.T("Sign out everywhere"), false, () => app.Confirm(Lang.T("Sign out on every device, this one included?"), Lang.T("Sign out"), () => Logout(true)), 26, -136, rw - 52);
            Plate(dev.transform, "Export", Lang.T("Download my data"), false, Export, 26, -202, rw - 52);
            Plate(dev.transform, "Delete", Lang.T("Delete account"), false, AskDelete, 26, -294, rw - 52, 50, 14);
        }

        const string LogoutQuestion = "Sign out on this device? The account's progress leaves this device; sign in again with the same Google or Apple account to get it back.";

        void AskDelete() => app.Confirm(Lang.T("Delete your account? Your progress, rating and sessions are erased and you leave the boards. An unused civilization change is lost. Past games stay in your opponents' archives as \"Deleted player\". This cannot be undone."), Lang.T("Delete"), DeleteNow);

        static string SinceText(AccountInfo acc) => acc.Since > 0
            ? System.DateTimeOffset.FromUnixTimeMilliseconds(acc.Since).LocalDateTime.ToString("d MMMM yyyy", Lang.Tr ? new System.Globalization.CultureInfo("tr-TR") : System.Globalization.CultureInfo.InvariantCulture)
            : "";

        const string RelayNote = "Apple hides your own address; this is the one it forwards to you.";

        /// <summary>One of the two sign-ins on the account's card: its address, or the button that connects it.</summary>
        void Method(Transform parent, int i, string provider, AccountInfo acc, float w)
        {
            bool on = acc.Methods.TryGetValue(provider, out var email);
            var row = Ui.Image(parent, "Method-" + provider, Theme.Hex("#0a0705", 0.35f), Theme.Rounded);
            row.rectTransform.At(26, -70 - i * 80, w - 52, 66, 0, 1);
            Mark(row.transform, Theme.Art("Ui/brand-" + provider), 20, 0, 34, 0.5f);
            Ui.Label(row.transform, "L", SignInFlow.NameOf(provider), Theme.Name, 23, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold).rectTransform.At(66, 0, 130, 30, 0, 0.5f);
            string note = on && AccountInfo.Relayed(email) ? Lang.T(RelayNote) : null;
            bool plain = on && email != null;
            var v = Ui.Label(row.transform, "V", on ? email ?? Lang.T("Connected") : Lang.T("Not connected"), Theme.Name, 22, plain ? Win.Ivory : Win.Muted, TextAnchor.MiddleLeft, plain ? FontStyle.Bold : FontStyle.Italic);
            v.rectTransform.At(200, note == null ? 0 : 13, w - 52 - 220 - (on ? 0 : 190), 30, 0, 0.5f);
            if (note != null) Ui.Label(row.transform, "Note", note, Theme.Name, 15, Win.Sand, TextAnchor.MiddleLeft).rectTransform.At(200, -16, w - 52 - 220, 24, 0, 0.5f);
            if (!on) ConnectPlate(row.transform, provider, 176, 50, 17);
        }

        void ConnectPlate(Transform row, string provider, float w, float h, int size)
        {
            var b = Win.Plate(row, "Connect-" + provider, Lang.T("Connect"), true, () => SignIn(provider), size);
            b.GetComponent<RectTransform>().At(-12, 0, w, h, 1, 0.5f);
            b.interactable = !busy && !flow.Pending && flow.Providers?.CanUse(provider) == true;
        }

        /// <summary>Why to connect the other one too.</summary>
        void ConnectNote(Transform parent, AccountInfo acc, float x, float y, float w, float h, int size) =>
            GoldNote(parent, "ConnectNote", Lang.F("Connect {0} too: whichever one you choose on the web, iPhone or Android, the same progress opens.", SignInFlow.NameOf(acc.Provider == "apple" ? "google" : "apple")), x, y, w, h, size);

        /// <summary>Before a guest becomes an account: the name they have now is the one that stays.</summary>
        string NameNoteText
        {
            get
            {
                var name = Store.Profile.DisplayName;
                if (!Store.Profile.onboarded || name.Length == 0) return null;
                if (askedName != name) AskName(name);
                return Lang.F(nameTaken ? "The name “{0}” belongs to another account. If it is yours, sign in with it; a new account chooses its name in the profile afterwards."
                    : "A new account takes the name “{0}”, and it can't be changed later. If you want another one, change it in your profile first.", name);
            }
        }
        string askedName;
        bool nameTaken;
        async void AskName(string name)
        {
            askedName = name;
            nameTaken = false;
            if (await Net.Client.NameFree(name) != false || root == null || askedName != name || Net.Client.Account != null) return;
            nameTaken = true;
            Paint();
        }
        static void GoldNote(Transform parent, string id, string text, float x, float y, float w, float h, int size)
        {
            var box = Ui.Image(parent, id, Theme.Hex("#c99a4e", 0.14f), Theme.Rounded);
            box.rectTransform.At(x, y, w, h, 0, 1);
            var t = Ui.Label(box.transform, "Text", text, Theme.Name, size, Win.Ivory, TextAnchor.MiddleLeft);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.rectTransform.Fill(18, 6, 18, 6);
        }

        void Fact(Transform parent, int i, string label, string value, float w)
        {
            float y = -70 - i * 80;
            var row = Ui.Image(parent, "Fact" + i, Theme.Hex("#0a0705", 0.35f), Theme.Rounded);
            row.rectTransform.At(26, y, w - 52, 66, 0, 1);
            var l = Ui.Label(row.transform, "L", Ui.Spaced(Lang.Upper(label), 1), Theme.BodyBold, 14, Win.Muted, TextAnchor.MiddleLeft);
            l.rectTransform.At(20, 0, 170, 30, 0, 0.5f);
            Ui.Label(row.transform, "V", value, Theme.Name, 22, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold).rectTransform.At(200, 0, w - 52 - 220, 30, 0, 0.5f);
        }

        /// <summary>The provider's mark (Google's G on a white disc, Apple's logo in white).</summary>
        void Mark(Transform parent, Sprite mark, float x, float y, float d, float ay)
        {
            var disc = Ui.Image(parent, "Mark", mark == Theme.Art("Ui/brand-google") ? Color.white : new Color(0, 0, 0, 0), Theme.Rounded);
            disc.rectTransform.At(x, y, d, d, 0, ay);
            var img = Ui.Image(disc.transform, "Logo", Color.white, mark);
            img.preserveAspect = true;
            img.rectTransform.Fill(d * 0.12f, d * 0.12f, d * 0.12f, d * 0.12f);
        }

        // ───────────────────────── account actions ─────────────────────────

        async void LoadProviders()
        {
            if (net == null || busy) return;
            bool retry = flow.Providers != null;
            flow.Forget();
            error = null;
            if (retry && tab == Tab.Account && CanSignIn) Paint();
            await flow.Load();
            if (root == null) return;
            if (tab == Tab.Account && CanSignIn) Paint();
        }

        /// <summary>There is still a sign-in to choose: a guest, or an account that has only one of the two.</summary>
        bool CanSignIn => (net.Account?.Methods.Count ?? 0) < 2;

        async void SignIn(string provider)
        {
            if (busy || net == null || flow.Pending || flow.Providers?.CanUse(provider) != true) return;
            Busy(true);
            var r = await flow.Start(provider, net.Account != null);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            Paint();
        }

        void SignInEnded(ApiResult r, string state)
        {
            error = r.Ok || r.Error == "cancelled" ? null : ErrorText(r);
            if (r.Ok && state == "other_account")
            {
                if (root == null) return;
                Paint();
                AskJoin(flow.AttemptId, OtherAccount.From(Json.Obj(r.Body, "other")));
                return;
            }
            if (r.Ok) app.Toast(Lang.T(state == "linked" ? "Connected. Both now open this account." : state == "account_created" ? "Your account is ready." : "Signed in. Welcome back!"));
            if (root != null) Paint();
        }

        /// <summary>The sign-in just proven has an account of its own: both are the player's, so they can become one.</summary>
        void AskJoin(string id, OtherAccount other)
        {
            if (other == null) return;
            app.Confirm(Lang.F("This sign-in already has its own progress: “{0}”, {1} game points, {2} matches. Join it to this account? Your name and civilization here ({3}) stay; the higher count, all achievements, the better rating, games and friends are kept. This cannot be undone.",
                other.Name, other.Points, other.Matches, Store.Profile.DisplayName), Lang.T("Join accounts"), () => Join(id));
        }

        async void Join(string id)
        {
            Busy(true);
            await CloudSync.Flush();   // what was just earned here is part of it
            var r = await net.JoinAccounts(id);
            Busy(false);
            if (r.Ok) app.Toast(Lang.T("The two accounts are one now."));
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            Paint();
        }

        async void DeleteNow()
        {
            Busy(true);
            var r = await net.DeleteAccount();
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            app.Toast(Lang.T("Your account was deleted."));
            Paint();
        }

        async void Logout(bool everywhere)
        {
            if (net == null) return;
            Busy(true);
            await CloudSync.Flush();   // what was just earned goes to the account first
            var r = await net.Logout(everywhere);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            app.Toast(Lang.T("Signed out."));
            Paint();
        }

        async void DeleteGuest()
        {
            if (net == null) return;
            Busy(true);
            var r = await net.DeleteAccount();
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            app.Toast(Lang.T("Deleted."));
            Paint();
        }

        /// <summary>The server's copy of the player's data, saved as a JSON file next to the game's saved data.</summary>
        async void Export()
        {
            if (net == null) return;
            Busy(true);
            var text = await net.ExportData();
            Busy(false);
            if (root == null) return;
            if (text == null) { app.Toast(Lang.T("Something went wrong. Please try again.")); return; }
            try
            {
                var path = System.IO.Path.Combine(Application.persistentDataPath, "chess-civilizations-data.json");
                System.IO.File.WriteAllText(path, text);
                app.Toast(Lang.F("Saved: {0}", path));
            }
            catch { app.Toast(Lang.T("Something went wrong. Please try again.")); }
        }

        void Busy(bool on)
        {
            busy = on;
            if (on) error = null;
            if (root != null && on) Paint();
        }

        void Fail(ApiResult r)
        {
            error = ErrorText(r);
            Paint();
        }

        public static string ErrorText(ApiResult r)
        {
            var e = r.Error ?? "generic";
            return Lang.T(e switch
            {
                "network" or "no_server" => "The server cannot be reached. Check your connection.",
                "no_session" => "The connection to the server is not ready yet. Try again in a moment.",
                "rate_limited" => "Too many attempts. Wait a few minutes and try again.",
                "accounts_unavailable" or "provider_unavailable" => "Signing in is not available on this server right now.",
                "banned" => "Online play is closed for this account after reports were reviewed. Write to support if you think this is a mistake.",
                "already_signed_in" => "You are already signed in.",
                "already_linked" => "This account already has a sign-in of this kind.",
                "provider_refused" => "The sign-in could not be confirmed. Please try again.",
                "provider_unreachable" => "The sign-in service cannot be reached right now. Try again in a moment.",
                "expired" => "The sign-in took too long. Please start again.",
                "used" => "This sign-in was already used. Please start again.",
                "finish_match_first" => "Finish (or leave) your current online game first.",
                "account_required" => "This needs an account.",
                "not_found" => "Not found.",
                "too_many_blocks" => "You have blocked as many players as possible.",
                _ => "Something went wrong. Please try again.",
            });
        }

        // ───────────────────────── archive and blocks ─────────────────────────

        async void Load()
        {
            if (net == null) return;
            if (tab == Tab.Games && !gamesLoaded)
            {
                Busy(true);
                var (r, page) = await net.Archive();
                Busy(false);
                if (root == null) return;
                if (!r.Ok) { Fail(r); return; }
                games = page.Games; gamesMore = page.More; gamesLoaded = true;
                Paint();
            }
            else if (tab == Tab.Blocked && blocked == null)
            {
                Busy(true);
                var (r, list) = await net.Blocks();
                Busy(false);
                if (root == null) return;
                if (!r.Ok) { Fail(r); return; }
                blocked = list;
                Paint();
            }
        }

        async void More()
        {
            if (busy || games.Count == 0) return;
            Busy(true);
            var (r, page) = await net.Archive(games[games.Count - 1].EndedAt);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            games.AddRange(page.Games); gamesMore = page.More;
            Paint();
        }

        static string ResultWord(ArchivedGame g) => Lang.T(g.Outcome == "win" ? "Win" : g.Outcome == "loss" ? "Loss" : "Draw");

        static string EndWord(string reason) => reason == null ? "" : Lang.T(reason switch
        {
            "checkmate" => "checkmate",
            "resignation" => "resigned",
            "timeout" => "on time",
            "timeout_insufficient" => "time, no mate possible",
            "agreement" => "agreed",
            "stalemate" => "stalemate",
            "insufficient_material" => "insufficient material",
            "dead_position" => "dead position",
            "threefold_repetition" or "fivefold_repetition" => "repetition",
            "fifty_moves" => "50-move rule",
            "seventy_five_moves" => "75-move rule",
            "abandoned" or "abandoned_draw" => "opponent left",
            _ => reason,
        });

        static string Meta(ArchivedGame g)
        {
            var parts = new List<string> { g.Tc, Lang.T(g.Rated ? "Ranked" : "Private room") };
            var end = EndWord(g.Reason);
            if (end.Length > 0) parts.Add(end);
            parts.Add(Lang.F("{0} moves", (g.Plies + 1) / 2));
            return Ui.Spaced(Lang.Upper(string.Join(" · ", parts)), 1);
        }

        void GamesTab(RectTransform body)
        {
            if (gamesAt == GamesAt.Game && game != null) { Replay(body); return; }
            if (gamesAt == GamesAt.Report && game != null) { ReportForm(body); return; }
            if (!gamesLoaded)
            {
                Centre(body, Lang.T(busy ? "Loading…" : "Game archive"), error ?? "");
                if (!busy && error != null) Plate(body, "Retry", Lang.T("Try again"), true, Load, (W - 240) / 2, -470, 240);
                return;
            }
            if (games.Count == 0) { Centre(body, Lang.T("No finished online games yet."), Lang.T("Finished online games are kept for 12 months; only you and your opponent can open them.")); return; }
            var well = Win.Well(body, "List");
            well.rectTransform.At(44, -24, W - 88, BodyH - 48, 0, 1);
            // a scrolling list of rows
            var viewport = Ui.Rect("GameList", well.transform).Fill(10, 10, 10, 50);
            viewport.gameObject.AddComponent<RectMask2D>();
            var content = Ui.Rect("Content", viewport);
            float rowH = 74, rowW = W - 88 - 20;
            int rows = games.Count + (gamesMore ? 1 : 0);
            content.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, rows * (rowH + 8)));
            var scroll = viewport.gameObject.AddComponent<ScrollRect>();
            scroll.content = content; scroll.horizontal = false; scroll.movementType = ScrollRect.MovementType.Clamped; scroll.scrollSensitivity = 30;
            Win.KeepPlace(scroll);
            for (int i = 0; i < games.Count; i++)
            {
                var g = games[i];
                var row = Win.Plate(content, "Game" + i, "", false, () => Open(g), 16);
                row.GetComponent<RectTransform>().At(0, -i * (rowH + 8), rowW, rowH, 0, 1);
                row.interactable = !busy;
                var badge = Ui.Image(row.transform, "Badge", g.Outcome == "win" ? Win.Gold : g.Outcome == "loss" ? Theme.Hex("#7a2a24") : Theme.Hex("#4b433a"), Theme.Rounded);
                badge.rectTransform.At(20, 0, 140, 34, 0, 0.5f);
                var bt = Ui.Label(badge.transform, "T", Ui.Spaced(Lang.Upper(ResultWord(g)), 1), Theme.BodyBold, 14, g.Outcome == "win" ? Win.Ink : Win.Ivory, TextAnchor.MiddleCenter);
                bt.rectTransform.Fill();
                var name = Ui.Label(row.transform, "Name", g.OpponentDeleted ? Lang.T("Deleted player") : g.Opponent.Name, Theme.Name, 22, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
                name.rectTransform.At(180, 12, rowW - 520, 30, 0, 0.5f);
                var meta = Ui.Label(row.transform, "Meta", Meta(g), Theme.BodyBold, 13, Win.Muted, TextAnchor.MiddleLeft);
                meta.rectTransform.At(180, -16, rowW - 520, 22, 0, 0.5f);
                var date = System.DateTimeOffset.FromUnixTimeMilliseconds(g.EndedAt).LocalDateTime.ToString("d MMM yyyy", Lang.Tr ? new System.Globalization.CultureInfo("tr-TR") : System.Globalization.CultureInfo.InvariantCulture);
                var d = Ui.Label(row.transform, "Date", date, Theme.Name, 18, Win.Muted, TextAnchor.MiddleRight);
                d.rectTransform.At(-24, 0, 170, 28, 1, 0.5f);
                if (g.RatingBefore.HasValue && g.RatingAfter.HasValue)
                {
                    int diff = g.RatingAfter.Value - g.RatingBefore.Value;
                    var rd = Ui.Label(row.transform, "Rating", (diff >= 0 ? "+" : "") + diff, Theme.BodyBold, 18, diff >= 0 ? Theme.Hex("#9fd08a") : Theme.Danger, TextAnchor.MiddleRight);
                    rd.rectTransform.At(-210, 0, 90, 28, 1, 0.5f);
                }
            }
            if (gamesMore) Plate(content, "More", Lang.T("Older games"), false, More, (rowW - 300) / 2, -games.Count * (rowH + 8) - 6, 300, 56);
            var note = Ui.Label(well.transform, "Note", Lang.T("Finished online games are kept for 12 months; only you and your opponent can open them."), Theme.Name, 17, Win.Muted, TextAnchor.MiddleLeft, FontStyle.Italic);
            note.rectTransform.At(24, 24, W - 140, 26, 0, 0);
        }

        void Open(ArchivedGame g) => OpenId(g.Id, false);

        async void OpenId(string id, bool report)
        {
            if (busy) return;
            Busy(true);
            var (r, full) = await net.Archived(id);
            Busy(false);
            if (root == null) return;
            if (!r.Ok || full == null) { Fail(r); return; }
            game = full;
            positions = new List<ChessBoard>();
            played = new List<PlayedMove>();
            var b = new ChessBoard(string.IsNullOrEmpty(full.StartFen) ? ChessBoard.StartFen : full.StartFen);
            positions.Add(b.Clone());
            played.Add(null);
            foreach (var m in full.Moves ?? new List<ArchivedMove>())
            {
                var pm = b.TryPlayUci(m.Uci);
                if (pm == null) break;
                positions.Add(b.Clone());
                played.Add(pm);
            }
            ply = positions.Count - 1;
            gamesAt = report && full.Opponent != null && !full.OpponentDeleted ? GamesAt.Report : GamesAt.Game;
            if (report) { reportReason = "cheating"; reportBlock = true; error = null; }
            Paint();
        }

        void Replay(RectTransform body)
        {
            float size = BodyH - 50;
            var holder = Ui.Rect("BoardHolder", body).At(44, -24, size, size, 0, 1);
            var look = Store.Profile.look;
            view = BoardView.Create(holder, size, look.board, Looks.PieceSet(look), game.You == "b" ? Side.Black : Side.White);
            view.SetInteractive(false);

            float x = 44 + size + 40, w = W - x - 44;
            var side = Ui.Rect("Side", body).At(x, -24, w, BodyH - 48, 0, 1);
            var head = Ui.Label(side, "Head", (game.OpponentDeleted ? Lang.T("Deleted player") : game.Opponent.Name) + "  ·  " + ResultWord(game), Theme.Name, 28, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
            head.rectTransform.At(0, -4, w, 38, 0, 1);
            var meta = Ui.Label(side, "Meta", Meta(game), Theme.BodyBold, 14, Win.Muted, TextAnchor.MiddleLeft);
            meta.rectTransform.At(0, -46, w, 24, 0, 1);

            float bw = 76;
            Plate(side, "First", "«", false, () => Show(0), 0, -84, bw, 52, 22);
            Plate(side, "Prev", "‹", false, () => Show(ply - 1), bw + 8, -84, bw, 52, 22);
            plyLabel = Ui.Label(side, "Ply", "", Theme.BodyBold, 18, Win.Muted, TextAnchor.MiddleCenter);
            plyLabel.rectTransform.At(2 * (bw + 8), -84, w - 4 * (bw + 8) + 8, 52, 0, 1);
            Plate(side, "Next", "›", false, () => Show(ply + 1), w - 2 * bw - 8, -84, bw, 52, 22);
            Plate(side, "Last", "»", false, () => Show(positions.Count - 1), w - bw, -84, bw, 52, 22);

            var well = Win.Well(side, "Moves");
            well.rectTransform.At(0, -150, w, 250, 0, 1);
            movesText = Ui.Label(well.transform, "Text", "", Theme.Name, 20, Win.Text, TextAnchor.UpperLeft);
            movesText.rectTransform.Fill(18, 14, 18, 14);
            movesText.horizontalOverflow = HorizontalWrapMode.Wrap;
            movesText.verticalOverflow = VerticalWrapMode.Truncate;
            movesText.supportRichText = true;

            ErrorLine(side, 0, -410, w);
            float pw = (w - 12) / 2;
            float y = -460;
            if (positions.Count >= 3)   // two moves or more: the game analysis, as after a game on the game screen
            {
                Plate(side, "Analyse", Lang.T("Analyse the game"), true, Analyse, 0, y, w, 54);
                y -= 66;
            }
            Plate(side, "Pgn", Lang.T("Copy PGN"), positions.Count < 3, () => { GUIUtility.systemCopyBuffer = game.Pgn(Store.Profile.DisplayName); app.Toast(Lang.T("PGN copied to the clipboard")); }, 0, y, pw, 54);
            Plate(side, "List", Lang.T("All games"), false, () => { gamesAt = GamesAt.List; error = null; Paint(); if (!gamesLoaded) Load(); }, pw + 12, y, pw, 54);
            if (!game.OpponentDeleted)
            {
                y -= 66;
                Plate(side, "Block", Lang.T("Block"), false, () => app.Confirm(Lang.F("Block {0}? You will not meet in the queue, their invites and watch codes will not work for you, and their quick phrases will not reach you.", game.Opponent.Name), Lang.T("Block"), Block), 0, y, pw, 54);
                Plate(side, "Report", Lang.T("Report"), false, () => { gamesAt = GamesAt.Report; error = null; Paint(); }, pw + 12, y, pw, 54);
            }
            Show(ply);
        }

        /// <summary>The game analysis for the archived game (AnalysisWindow); a key moment steps the replay to the
        /// position the move was played in and marks the better move.</summary>
        void Analyse()
        {
            if (game == null || positions == null) return;
            var moves = new List<string>();
            for (int i = 1; i < played.Count; i++) moves.Add(played[i].Move.Uci);
            string fen0 = positions[0].Fen();
            AnalysisWindow.Open(app, fen0, moves, m =>
            {
                if (root == null || view == null || gamesAt != GamesAt.Game) return;
                Show(m.Ply);
                if (m.BestUci != null) view.ShowHint(Sq.Parse(m.BestUci.Substring(0, 2)), Sq.Parse(m.BestUci.Substring(2, 2)));
                app.Toast(AnalysisWindow.Line(fen0, m));
            });
        }

        void Show(int p)
        {
            if (positions == null || view == null) return;
            ply = Mathf.Clamp(p, 0, positions.Count - 1);
            var pos = positions[ply];
            var pm = played[ply];
            view.SetPosition(pos);
            view.MarkState(pm?.Move.From ?? -1, pm?.Move.To ?? -1, pos.InCheck() ? pos.KingSquare(pos.Turn) : -1);
            if (plyLabel != null) plyLabel.text = $"{ply} / {positions.Count - 1}";
            if (movesText == null) return;
            // the move list: the current move in gold; the window shows the part around it
            var start = positions[0];
            bool blackFirst = start.Turn == Side.Black;
            var sb = new StringBuilder();
            int no = 1;
            var lines = new List<string>();
            for (int i = 1; i < positions.Count; i++)
            {
                bool white = ((i - 1) % 2 == 0) != blackFirst;
                if (white || i == 1) { if (sb.Length > 0) { lines.Add(sb.ToString()); sb.Clear(); } sb.Append($"<color=#a3927b>{no}.{(white ? "" : "..")}</color> "); }
                var san = game.Moves[i - 1].San;
                sb.Append(i == ply ? $"<b><color=#e3c287>{san}</color></b>" : san).Append("   ");
                if (!white) no++;
            }
            if (sb.Length > 0) lines.Add(sb.ToString());
            int cur = ply == 0 ? 0 : (ply - 1 + (blackFirst ? 1 : 0)) / 2;
            int from = Mathf.Max(0, Mathf.Min(cur - 3, lines.Count - 7));
            movesText.text = lines.Count == 0 ? Lang.T("Start") : string.Join("\n", lines.GetRange(from, Mathf.Min(7, lines.Count - from)));
        }

        async void Block()
        {
            if (game == null) return;
            Busy(true);
            var r = await net.Block(game.Opponent.Id);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            blocked = null;
            app.Toast(Lang.F("{0} is blocked.", game.Opponent.Name));
            Paint();
        }

        void ReportForm(RectTransform body)
        {
            float w = 1000, x = (W - w) / 2;
            var c = Card(body, "Report", x, -24, w, BodyH - 48, Lang.F("Report {0}", game.Opponent.Name));
            Win.Caption(c.transform, "Why", Lang.T("What happened?"), 26, -62, 400);
            string[] labels = { "Cheating (engine help)", "Abusive behaviour", "Offensive name", "Something else" };
            for (int i = 0; i < Reasons.Length; i++)
            {
                var reason = Reasons[i];
                Plate(c.transform, "R" + reason, Lang.T(labels[i]), reportReason == reason, () => { reportReason = reason; Paint(); }, 26 + (i % 2) * ((w - 52) / 2 + 6), -92 - (i / 2) * 64, (w - 52) / 2 - 6, 54, 15);
            }
            Plate(c.transform, "AlsoBlock", (reportBlock ? "✓  " : "") + Lang.T("Also block this player"), reportBlock, () => { reportBlock = !reportBlock; Paint(); }, 26, -232, w - 52, 54, 15);
            Para(c.transform, "Note", Lang.T("The report goes to the moderators with this game. The player is not told who reported them."), 26, -300, w - 52, 50, 18, Win.Muted, FontStyle.Italic);
            ErrorLine(c.transform, 26, -356, w - 52);
            Plate(c.transform, "Send", Lang.T("Send report"), true, SendReport, w - 26 - 260, -420, 260, 58, 17);
            Plate(c.transform, "Cancel", Lang.T("Cancel"), false, () => { gamesAt = GamesAt.Game; error = null; Paint(); }, w - 26 - 260 - 16 - 200, -422, 200, 54);
        }

        async void SendReport()
        {
            if (busy || game == null) return;
            Busy(true);
            var r = await net.Report(game.Id, game.Opponent.Id, reportReason, reportBlock);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            if (reportBlock) blocked = null;
            app.Toast(Lang.T("Thank you. The report was sent."));
            gamesAt = GamesAt.Game;
            Paint();
        }

        void BlockedTab(RectTransform body)
        {
            if (blocked == null)
            {
                Centre(body, Lang.T(busy ? "Loading…" : "Blocked"), error ?? "");
                return;
            }
            Para(body, "Note", Lang.T("Blocked players do not meet you in the queue, cannot join your rooms or watch your games, and their phrases do not reach you."), 44, -24, W - 88, 56, 19, Win.Muted, FontStyle.Italic);
            if (blocked.Count == 0) { Centre(body, Lang.T("You have not blocked anyone."), ""); return; }
            for (int i = 0; i < blocked.Count && i < 7; i++)
            {
                var p = blocked[i];
                var row = Ui.Image(body, "Row" + i, Theme.Hex("#0a0705", 0.35f), Theme.Rounded);
                row.rectTransform.At(44, -96 - i * 76, W - 88, 66, 0, 1);
                var civ = System.Array.Find(Catalog.Civs, c => c.Key == p.Civ);
                if (civ != null)
                {
                    var em = Ui.Picture(row.transform, "Emblem", Theme.Emblem(civ.Id));
                    em.rectTransform.At(16, 0, 44, 44, 0, 0.5f);
                }
                var n = Ui.Label(row.transform, "Name", p.Name, Theme.Name, 22, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
                n.rectTransform.At(76, 0, W - 400, 30, 0, 0.5f);
                var id = p.Id;
                var b = Win.Plate(row.transform, "Unblock", Lang.T("Unblock"), false, () => Unblock(id), 15);
                b.GetComponent<RectTransform>().At(-12, 0, 180, 48, 1, 0.5f);
                b.interactable = !busy;
            }
            ErrorLine(body, 44, -96 - Mathf.Min(blocked.Count, 7) * 76, W - 88);
        }

        async void Unblock(string id)
        {
            if (busy) return;
            Busy(true);
            var r = await net.Unblock(id);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            blocked?.RemoveAll(b => b.Id == id);
            app.Toast(Lang.T("Unblocked."));
            Paint();
        }
    }
}
