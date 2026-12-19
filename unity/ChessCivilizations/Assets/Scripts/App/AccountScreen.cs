// Account window (web: src/ui/AccountView.ts) – three tabs:
//  • Account: sign up / sign in with an e-mail address or a phone number and a password, the masked
//    addresses (adding or changing one with the password), changing the password, sign out here /
//    everywhere, data export, deleting the account (with the password) or the guest record;
//  • Game archive: finished online games, newest first; one opens on a board with step buttons, the game analysis (and the
//    arrow keys), PGN to the clipboard, block and report;
//  • Blocked: the blocked players, with Unblock.
// The addresses and passwords typed here are only sent to the server, never logged or saved.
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

        enum Step { Home, Contact, Password, Delete, Reset }
        enum GamesAt { List, Game, Report }

        const float W = 1500, BodyH = 698;
        static readonly string[] Reasons = { "cheating", "abuse", "name", "other" };

        Tab tab;
        Step step = Step.Home;
        bool signUp = true;
        ContactKind contactKind = ContactKind.Email;
        string id = "", phone = "", password = "", newPassword = "", value = "";
        // forgotten password: the mailed code; resetSent: the code step; resetOk: the server mails codes (null: not asked yet)
        string code = "";
        bool resetSent;
        bool? resetOk;
        Button submit;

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
                net.AccountChanged += OnAccount;
                net.StatusChanged += OnStatus;
                Net.Connect();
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
            if (net == null) return;
            net.AccountChanged -= OnAccount;
            net.StatusChanged -= OnStatus;
        }

        public override bool OnEscape()
        {
            if (tab == Tab.Games && gamesAt != GamesAt.List) { gamesAt = gamesAt == GamesAt.Report ? GamesAt.Game : GamesAt.List; Paint(); if (gamesAt == GamesAt.List && !gamesLoaded) Load(); return true; }
            if (tab == Tab.Account && step != Step.Home) { Home(); return true; }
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
            submit = null; plyLabel = null; movesText = null; view = null;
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
            else Win.Status(f, Lang.T("Playing as a guest"), Lang.T("Sign up to keep your rating on every device"));
            Win.Actions(f, (Lang.T("Back"), false, () => app.Show(BackTo)));

            if (!Net.Configured)
            {
                Centre(f.Body, Lang.T("Online play is off"), Lang.T("Set the game server in Settings to use an account."));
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

        InputField Field(Transform parent, string name, string value, string placeholder, int limit, InputField.ContentType type, float x, float y, float w, System.Action<string> set)
        {
            var field = Win.Field(parent, name, value, placeholder, limit);
            field.contentType = type;
            if (type == InputField.ContentType.IntegerNumber) field.keyboardType = TouchScreenKeyboardType.NumberPad;
            field.GetComponent<RectTransform>().At(x, y, w, 60, 0, 1);
            field.textComponent.fontSize = 24;
            ((Text)field.placeholder).fontSize = 22;
            field.onValueChanged.AddListener(v => set(v));
            field.onEndEdit.AddListener(_ => { if (Input.GetKeyDown(KeyCode.Return) || Input.GetKeyDown(KeyCode.KeypadEnter)) Submit(); });
            return field;
        }

        Button Plate(Transform parent, string name, string label, bool gold, UnityEngine.Events.UnityAction act, float x, float y, float w, float h = 54, int size = 16)
        {
            var b = Win.Plate(parent, name, label, gold, act, size);
            b.GetComponent<RectTransform>().At(x, y, w, h, 0, 1);
            b.interactable = !busy;
            return b;
        }

        // ───────────────────────── account tab ─────────────────────────

        void AccountTab(RectTransform body, AccountInfo acc)
        {
            if (step == Step.Contact) { ContactStep(body); return; }
            if (step == Step.Password) { PasswordStep(body); return; }
            if (step == Step.Delete) { DeleteStep(body); return; }
            if (step == Step.Reset) { ResetStep(body); return; }
            float lw = 800, rx = 44 + lw + 30, rw = W - rx - 44;
            if (acc == null)
            {
                bool up = signUp;
                var c = Card(body, "SignIn", 44, -30, lw, BodyH - 60, Lang.T("Sign up or sign in"));
                Para(c.transform, "Lead", Lang.T(up ? "Write your e-mail address and your phone number and choose a password. Your progress and rating move to the account; you can sign in with either." : "Sign in with the e-mail address or phone number of your account and its password."), 26, -60, lw - 52, 60);
                for (int i = 0; i < 2; i++)
                {
                    bool m = i == 0;
                    Plate(c.transform, "Mode" + i, Lang.T(m ? "Sign up" : "Sign in"), up == m, () => { signUp = m; error = null; Paint(); if (!m) CheckReset(); }, 26 + i * ((lw - 52) / 2 + 4), -128, (lw - 52) / 2 - 4, 54);
                }
                if (up)
                {
                    // sign-up: the e-mail address and the phone number side by side (both needed)
                    float half = (lw - 52 - 12) / 2;
                    Win.Caption(c.transform, "CapId", Lang.T("E-mail"), 26, -200, half);
                    var emailField = Field(c.transform, "Id", id, "name@example.com", 254, InputField.ContentType.EmailAddress, 26, -226, half, v => id = v);
                    emailField.keyboardType = TouchScreenKeyboardType.EmailAddress;
                    Win.Caption(c.transform, "CapPhone", Lang.T("Phone"), 26 + half + 12, -200, half);
                    var phoneField = Field(c.transform, "Phone", phone, "0532 123 45 67", 32, InputField.ContentType.Standard, 26 + half + 12, -226, half, v => phone = v);
                    phoneField.keyboardType = TouchScreenKeyboardType.PhonePad;
                }
                else
                {
                    Win.Caption(c.transform, "CapId", Lang.T("E-mail or phone"), 26, -200, 400);
                    var idField = Field(c.transform, "Id", id, "name@example.com · 0532 123 45 67", 254, InputField.ContentType.EmailAddress, 26, -226, lw - 52, v => id = v);
                    idField.keyboardType = TouchScreenKeyboardType.EmailAddress;
                }
                float y = -292;
                if (up) { Para(c.transform, "IdHint", Lang.T("One account per e-mail address and per phone number. Phone: 0532 123 45 67 or +90 532 123 45 67."), 26, y, lw - 52, 44, 17, Win.Muted, FontStyle.Italic); y -= 48; }
                else y -= 0;
                Win.Caption(c.transform, "CapPw", Lang.T("Password"), 26, y, 400);
                var pwField = Field(c.transform, "Pw", password, "", 128, InputField.ContentType.Password, 26, y - 26, lw - 52, v => { password = v; if (submit != null) submit.interactable = !busy && password.Length >= NetClient.MinPassword; });
                y -= 92;
                if (up) Para(c.transform, "PwHint", Lang.T("At least 8 characters."), 26, y, lw - 52, 30, 17, Win.Muted, FontStyle.Italic);
                else Para(c.transform, "Note", Lang.T("Signing in puts this device's guest progress aside; it comes back when you sign out.") + (resetOk == true ? "" : " " + Lang.T("Forgot your password? Write to support from your account's e-mail address or phone.")), 26, y, lw - 52, 66, 17, Win.Muted, FontStyle.Italic);
                if (!up && resetOk == true) Plate(c.transform, "Forgot", Lang.T("Forgot your password?"), false, OpenReset, 26, -562, 300, 54, 15);
                ErrorLine(c.transform, 26, up ? y - 38 : y - 70, lw - 300);
                if (up) Para(c.transform, "Consent", Lang.T("By creating an account you accept the terms of use and confirm you have read the privacy policy."), 26, -556, lw - 52 - 290, 66, 16, Win.Muted, FontStyle.Italic);
                submit = Plate(c.transform, "Submit", Lang.T(up ? "Create account" : "Sign in"), true, () => Submit(), lw - 26 - 260, -560, 260, 58, 17);
                submit.interactable = !busy && password.Length >= NetClient.MinPassword;

                var why = Card(body, "Why", rx, -30, rw, BodyH - 60, Lang.T("Why an account?"));
                string[] lines = { "Ranked games and the ranked board", "Your progress, rating and game archive on every device", "Block or report players", "Offline modes need no account" };
                for (int i = 0; i < lines.Length; i++) Para(why.transform, "Why" + i, "✓  " + Lang.T(lines[i]), 26, -66 - i * 40, rw - 52, 36);
                Plate(why.transform, "Export", Lang.T("Download my data"), false, Export, 26, -252, rw - 52);
                Plate(why.transform, "DelGuest", Lang.T("Delete my guest record on the server"), false, () =>
                    app.Confirm(Lang.T("Delete your guest record (name, games, rating) from the server? This device starts as a new guest."), Lang.T("Delete"), DeleteGuest), 26, -318, rw - 52, 54, 14);
                // privacy, support, terms: one size, one column
                Plate(why.transform, "Privacy", Lang.T("Privacy policy"), false, () => app.OpenLegal(LegalPage.Privacy), 26, -384, rw - 52, 54, 14);
                Plate(why.transform, "Support", Lang.T("Support and contact"), false, () => app.OpenLegal(LegalPage.Support), 26, -448, rw - 52, 54, 14);
                Plate(why.transform, "Terms", Lang.T("Terms of use"), false, () => app.OpenLegal(LegalPage.Terms), 26, -512, rw - 52, 54, 14);
                return;
            }
            var mine = Card(body, "Yours", 44, -30, lw, BodyH - 60, Lang.T("Your account"));
            Fact(mine.transform, 0, Lang.T("E-mail"), acc.Email, () => OpenContact(ContactKind.Email), lw);
            Fact(mine.transform, 1, Lang.T("Phone"), acc.Phone, () => OpenContact(ContactKind.Phone), lw);
            var since = acc.Since > 0 ? System.DateTimeOffset.FromUnixTimeMilliseconds(acc.Since).LocalDateTime.ToString("d MMMM yyyy", Lang.Tr ? new System.Globalization.CultureInfo("tr-TR") : System.Globalization.CultureInfo.InvariantCulture) : "";
            Fact(mine.transform, 2, Lang.T("Member since"), since, null, lw);
            Para(mine.transform, "Own", Lang.T("Your progress is saved to your account and comes with you to every device.") + " " + Lang.T("Only you see these addresses, and only partly. They are never shown to other players."), 26, -330, lw - 52, 84, 18, Win.Muted, FontStyle.Italic);
            ErrorLine(mine.transform, 26, -424, lw - 52);

            var dev = Card(body, "Devices", rx, -30, rw, BodyH - 60, Lang.T("Devices and data"));
            Plate(dev.transform, "Password", Lang.T("Change password"), false, () => { step = Step.Password; password = newPassword = ""; error = null; Paint(); }, 26, -70, rw - 52);
            Plate(dev.transform, "Logout", Lang.T("Sign out on this device"), false, () => app.Confirm(Lang.T("Sign out on this device? Your progress stays with the account; this device goes back to its guest."), Lang.T("Sign out"), () => Logout(false)), 26, -136, rw - 52);
            Plate(dev.transform, "LogoutAll", Lang.T("Sign out everywhere"), false, () => app.Confirm(Lang.T("Sign out on every device, this one included?"), Lang.T("Sign out"), () => Logout(true)), 26, -202, rw - 52);
            Plate(dev.transform, "Export", Lang.T("Download my data"), false, Export, 26, -268, rw - 52);
            Plate(dev.transform, "Delete", Lang.T("Delete account"), false, () => { step = Step.Delete; password = ""; error = null; Paint(); }, 26, -360, rw - 52, 50, 14);
        }

        void OpenContact(ContactKind kind)
        {
            step = Step.Contact; contactKind = kind; value = kind == ContactKind.Phone ? "" : ""; password = ""; error = null;
            Paint();
        }

        void Fact(Transform parent, int i, string label, string value, UnityEngine.Events.UnityAction change, float w)
        {
            float y = -70 - i * 80;
            var row = Ui.Image(parent, "Fact" + i, Theme.Hex("#0a0705", 0.35f), Theme.Rounded);
            row.rectTransform.At(26, y, w - 52, 66, 0, 1);
            var l = Ui.Label(row.transform, "L", Ui.Spaced(Lang.Upper(label), 1), Theme.BodyBold, 14, Win.Muted, TextAnchor.MiddleLeft);
            l.rectTransform.At(20, 0, 170, 30, 0, 0.5f);
            bool none = value == null;
            var v = Ui.Label(row.transform, "V", none ? Lang.T("Not added") : value, Theme.Name, 22, none ? Win.Muted : Win.Ivory, TextAnchor.MiddleLeft, none ? FontStyle.Italic : FontStyle.Bold);
            v.rectTransform.At(200, 0, w - 52 - 200 - 170, 30, 0, 0.5f);
            if (change == null) return;
            var b = Win.Plate(row.transform, "Change", Lang.T(none ? "Add" : "Change"), false, change, 14);
            b.GetComponent<RectTransform>().At(-12, 0, 140, 46, 1, 0.5f);
        }

        void ContactStep(RectTransform body)
        {
            float w = 900, x = (W - w) / 2;
            bool phone = contactKind == ContactKind.Phone;
            bool has = (phone ? net?.Account?.Phone : net?.Account?.Email) != null;
            var c = Card(body, "Contact", x, -30, w, BodyH - 60, Lang.T(phone ? (has ? "Change phone number" : "Add a phone number") : (has ? "Change e-mail address" : "Add an e-mail address")));
            Para(c.transform, "Lead", Lang.T(phone ? "You can sign in with this number too. One account per number." : "You can sign in with this address too. One account per address.") + " " + Lang.T("Your password confirms the change."), 26, -64, w - 52, 60);
            Win.Caption(c.transform, "Cap", Lang.T(phone ? "New phone number" : "New e-mail address"), 26, -140, 400);
            var field = phone
                ? Field(c.transform, "Value", value, "0532 123 45 67", 24, InputField.ContentType.Standard, 26, -168, w - 52, v => value = v)
                : Field(c.transform, "Value", value, "name@example.com", 254, InputField.ContentType.EmailAddress, 26, -168, w - 52, v => value = v);
            field.keyboardType = phone ? TouchScreenKeyboardType.PhonePad : TouchScreenKeyboardType.EmailAddress;
            Win.Caption(c.transform, "CapPw", Lang.T("Current password"), 26, -244, 400);
            Field(c.transform, "Pw", password, "", 128, InputField.ContentType.Password, 26, -272, w - 52, v => password = v);
            ErrorLine(c.transform, 26, -344, w - 52);
            Plate(c.transform, "Save", Lang.T("Save"), true, () => Submit(), w - 26 - 240, -410, 240, 58, 17);
            Plate(c.transform, "Cancel", Lang.T("Cancel"), false, Home, w - 26 - 240 - 16 - 200, -412, 200, 54);
        }

        void PasswordStep(RectTransform body)
        {
            float w = 900, x = (W - w) / 2;
            var c = Card(body, "Password", x, -30, w, BodyH - 60, Lang.T("Change password"));
            Para(c.transform, "Lead", Lang.T("Your other devices will have to sign in again with the new password."), 26, -64, w - 52, 60);
            Win.Caption(c.transform, "CapPw", Lang.T("Current password"), 26, -130, 400);
            Field(c.transform, "Pw", password, "", 128, InputField.ContentType.Password, 26, -158, w - 52, v => password = v);
            Win.Caption(c.transform, "CapNew", Lang.T("New password"), 26, -234, 400);
            Field(c.transform, "New", newPassword, "", 128, InputField.ContentType.Password, 26, -262, w - 52, v => newPassword = v);
            Para(c.transform, "Hint", Lang.T("At least 8 characters."), 26, -328, w - 52, 30, 17, Win.Muted, FontStyle.Italic);
            ErrorLine(c.transform, 26, -366, w - 52);
            Plate(c.transform, "Save", Lang.T("Save"), true, () => Submit(), w - 26 - 240, -430, 240, 58, 17);
            Plate(c.transform, "Cancel", Lang.T("Cancel"), false, Home, w - 26 - 240 - 16 - 200, -432, 200, 54);
        }

        void DeleteStep(RectTransform body)
        {
            float w = 900, x = (W - w) / 2;
            var c = Card(body, "Delete", x, -30, w, BodyH - 60, Lang.T("Delete the account"));
            string[] what = { "Your addresses, password, saved progress and sessions are erased.", "You leave the boards; your rating is gone.", "Past games stay in your opponents' archives as \"Deleted player\".", "The number and the address can open a new account later." };
            for (int i = 0; i < what.Length; i++) Para(c.transform, "W" + i, "•  " + Lang.T(what[i]), 26, -66 - i * 38, w - 52, 36);
            Win.Caption(c.transform, "CapPw", Lang.T("Your password, to confirm"), 26, -232, 400);
            Field(c.transform, "Pw", password, "", 128, InputField.ContentType.Password, 26, -260, w - 52, v => password = v);
            ErrorLine(c.transform, 26, -332, w - 52);
            Plate(c.transform, "Delete", Lang.T("Delete account"), true, () => app.Confirm(Lang.T("Delete the account for good? This cannot be undone."), Lang.T("Delete"), DeleteNow), w - 26 - 260, -400, 260, 58, 17);
            Plate(c.transform, "Cancel", Lang.T("Cancel"), false, Home, w - 26 - 260 - 16 - 200, -402, 200, 54);
        }

        /// <summary>Forgotten password: the e-mail address, then the mailed 6-digit code with the new password.</summary>
        void ResetStep(RectTransform body)
        {
            float w = 900, x = (W - w) / 2;
            var c = Card(body, "Reset", x, -30, w, BodyH - 60, Lang.T("Reset your password"));
            StepDots(c.transform, w - 26 - 70, -20);
            if (!resetSent)
            {
                Para(c.transform, "Lead", Lang.T("Type your account's e-mail address. We will send a 6-digit code to it."), 26, -64, w - 52, 60);
                Win.Caption(c.transform, "CapId", Lang.T("E-mail"), 26, -140, 400);
                var f = Field(c.transform, "Id", id, "name@example.com", 254, InputField.ContentType.EmailAddress, 26, -168, w - 52, v => id = v);
                f.keyboardType = TouchScreenKeyboardType.EmailAddress;
                Para(c.transform, "Phone", Lang.T("Signed up with a phone number only? Write to support from that phone."), 26, -240, w - 52, 30, 17, Win.Muted, FontStyle.Italic);
                ErrorLine(c.transform, 26, -280, w - 52);
                Plate(c.transform, "Send", Lang.T("Send code"), true, () => Submit(), w - 26 - 260, -410, 260, 58, 17);
                Plate(c.transform, "Back", Lang.T("Back to sign in"), false, Home, w - 26 - 260 - 16 - 240, -412, 240, 54);
                return;
            }
            Para(c.transform, "Lead", Lang.F("If {0} belongs to an account, the code is on its way. It works for 15 minutes; check your spam folder too.", id.Trim()), 26, -64, w - 52, 60);
            float half = (w - 52 - 16) / 2;
            Win.Caption(c.transform, "CapCode", Lang.T("Code"), 26, -140, half);
            var cf = Field(c.transform, "Code", code, "123456", 7, InputField.ContentType.IntegerNumber, 26, -168, half, v => code = v);
            cf.textComponent.fontSize = 30;
            cf.textComponent.alignment = TextAnchor.MiddleCenter;
            ((Text)cf.placeholder).alignment = TextAnchor.MiddleCenter;
            Win.Caption(c.transform, "CapNew", Lang.T("New password"), 26 + half + 16, -140, half);
            Field(c.transform, "New", newPassword, "", 128, InputField.ContentType.Password, 26 + half + 16, -168, half, v => newPassword = v);
            Para(c.transform, "Hint", Lang.T("At least 8 characters."), 26, -238, w - 52, 30, 17, Win.Muted, FontStyle.Italic);
            ErrorLine(c.transform, 26, -276, w - 52);
            Plate(c.transform, "Again", Lang.T("Send a new code"), false, SendResetCode, 26, -412, 240, 54);
            Plate(c.transform, "Back", Lang.T("Back to sign in"), false, Home, 26 + 240 + 16, -412, 220, 54);
            Plate(c.transform, "Confirm", Lang.T("Change password"), true, () => Submit(), w - 26 - 260, -410, 260, 58, 17);
        }

        /// <summary>The two-step marker (1, 2) at the top right of the reset card: the current step in gold.</summary>
        void StepDots(Transform parent, float x, float y, float d = 30)
        {
            for (int i = 0; i < 2; i++)
            {
                bool on = resetSent ? i == 1 : i == 0;
                var dot = Ui.Image(parent, "Dot" + i, on ? Theme.Hex("#d9b56a") : Theme.Hex("#0a0705", 0.45f), Theme.Rounded);
                dot.rectTransform.At(x + i * (d + 10), y, d, d, 0, 1);
                var n = Ui.Label(dot.transform, "N", (i + 1).ToString(), Theme.BodyBold, (int)(d * 0.5f), on ? Theme.Hex("#1b1206") : Win.Muted, TextAnchor.MiddleCenter);
                n.rectTransform.At(0, 0, d, d, 0.5f, 0.5f);
            }
        }

        void OpenReset()
        {
            step = Step.Reset; resetSent = false; code = newPassword = password = ""; error = null;
            if (!id.Contains("@")) id = "";
            Paint();
        }

        /// <summary>Asks the server once whether it mails reset codes; the sign-in form offers "Forgot your password?" then.</summary>
        async void CheckReset()
        {
            if (resetOk != null || net == null) return;
            resetOk = await net.ResetAvailable();
            if (root != null && resetOk == true && step == Step.Home && !signUp) Paint();
        }

        async void SendResetCode()
        {
            if (busy || net == null) return;
            if (!id.Contains("@") || id.Trim().Length < 5) { error = Lang.T("That is not an e-mail address."); Paint(); return; }
            Busy(true);
            var r = await net.RequestReset(id, Lang.Tr ? "tr" : "en");
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            resetSent = true; code = "";
            Paint();
        }

        async void ConfirmReset()
        {
            var digits = (code ?? "").Replace(" ", "");
            if (digits.Length != 6) { error = Lang.T("The code is wrong or has expired. Ask for a new code."); Paint(); return; }
            if (newPassword.Length < NetClient.MinPassword) { error = Lang.T("Choose a password of at least 8 characters."); Paint(); return; }
            Busy(true);
            var r = await net.ConfirmReset(id, digits, newPassword);
            if (r.Ok) r = await net.SignIn(id, newPassword);  // the new password signs this device in at once
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            id = code = newPassword = password = ""; resetSent = false; step = Step.Home;
            app.Toast(Lang.T("Password changed. Other devices were signed out."));
            Paint();
        }

        void Home() { step = Step.Home; error = null; password = newPassword = value = code = ""; resetSent = false; Paint(); }

        // ───────────────────────── account actions ─────────────────────────

        void Submit()
        {
            if (busy || net == null) return;
            switch (step)
            {
                case Step.Home: if (net.Account == null) Enter(); break;
                case Step.Contact: SaveContact(); break;
                case Step.Password: SavePassword(); break;
                case Step.Reset: if (resetSent) ConfirmReset(); else SendResetCode(); break;
            }
        }

        /// <summary>Signs up or signs in with what the form holds.</summary>
        async void Enter()
        {
            if (password.Length < NetClient.MinPassword) { error = Lang.T(signUp ? "Choose a password of at least 8 characters." : "Wrong e-mail/phone or password."); Paint(); return; }
            bool up = signUp;
            if (up && (!id.Contains("@") || id.Trim().Length < 5)) { error = Lang.T("That is not an e-mail address."); Paint(); return; }
            if (up && System.Linq.Enumerable.Count(phone, char.IsDigit) < 7) { error = Lang.T("That is not a mobile number. Write it like 0532 123 45 67 or with the country code."); Paint(); return; }
            Busy(true);
            var r = up ? await net.SignUp(id, phone, password, CloudSync.Current()) : await net.SignIn(id, password);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { password = ""; Fail(r); return; }
            id = phone = password = "";
            app.Toast(Lang.T(up ? "Your account is ready." : "Signed in. Welcome back!"));
            Paint();
        }

        async void SaveContact()
        {
            Busy(true);
            var r = await net.SetContact(contactKind, value, password);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            app.Toast(Lang.T("Saved."));
            Home();
        }

        async void SavePassword()
        {
            Busy(true);
            var r = await net.SetPassword(password, newPassword);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            app.Toast(Lang.T("Your password was changed. Other devices have to sign in again."));
            Home();
        }

        async void DeleteNow()
        {
            Busy(true);
            var r = await net.DeleteAccount(password);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            app.Toast(Lang.T("Your account was deleted."));
            Home();
        }

        async void Logout(bool everywhere)
        {
            if (net == null) return;
            Busy(true);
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
            var r = await net.DeleteAccount(null);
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
                "invalid_id" => "Write an e-mail address or a mobile number.",
                "invalid_phone" => "That is not a mobile number. Write it like 0532 123 45 67 or with the country code.",
                "invalid_email" => "That is not an e-mail address.",
                "weak_password" => "Choose a password of at least 8 characters.",
                "bad_credentials" => "Wrong e-mail/phone or password.",
                "wrong_password" => "That is not your current password.",
                "rate_limited" => "Too many attempts. Wait a few minutes and try again.",
                "accounts_unavailable" => "Accounts are not available on this server.",
                "email_taken" => "This e-mail address belongs to another account.",
                "phone_taken" => "This number belongs to another account.",
                "banned" => "Online play is closed for this account after reports were reviewed. Write to support if you think this is a mistake.",
                "same_address" => "That is already your address.",
                "already_signed_in" => "You are already signed in.",
                "bad_code" => "The code is wrong or has expired. Ask for a new code.",
                "reset_unavailable" => "Password reset by e-mail is not available right now. Write to support.",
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
            var viewport = Ui.Rect("Viewport", well.transform).Fill(10, 10, 10, 50);
            viewport.gameObject.AddComponent<RectMask2D>();
            var content = Ui.Rect("Content", viewport);
            float rowH = 74, rowW = W - 88 - 20;
            int rows = games.Count + (gamesMore ? 1 : 0);
            content.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, rows * (rowH + 8)));
            var scroll = viewport.gameObject.AddComponent<ScrollRect>();
            scroll.content = content; scroll.horizontal = false; scroll.movementType = ScrollRect.MovementType.Clamped; scroll.scrollSensitivity = 30;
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
