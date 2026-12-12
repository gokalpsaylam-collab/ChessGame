// Account window (web: src/ui/AccountView.ts) – three tabs:
//  • Account: sign up / sign in with a 6-digit code (phone first, then the e-mail address), the masked
//    addresses, changing one (a second code to the other address), sign out here / everywhere, data export,
//    deleting the account (codes to both addresses) or the guest record;
//  • Game archive: finished online games, newest first; one opens on a board with step buttons (and the
//    arrow keys), PGN to the clipboard, block and report;
//  • Blocked: the blocked players, with Unblock.
// The phone number, e-mail address and codes typed here are only sent to the server, never logged or saved.
using System.Collections.Generic;
using System.Text;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public class AccountScreen : ScreenBase
    {
        public enum Tab { Account, Games, Blocked }
        /// <summary>The tab the screen opens on (the lobby's "sign up" button opens Account).</summary>
        public static Tab OpenTab = Tab.Account;
        /// <summary>Where Back leads.</summary>
        public static ScreenId BackTo = ScreenId.Profile;

        enum Step { Home, Email, Change, Delete, Code }
        enum GamesAt { List, Game, Report }

        const float W = 1500, BodyH = 698;
        static readonly string[] Reasons = { "cheating", "abuse", "name", "other" };

        Tab tab;
        Step step = Step.Home;
        CodeChannel channel = CodeChannel.Sms, changeChannel = CodeChannel.Sms;
        string phone = "+90 ", email = "", code = "", confirmCode = "";
        // the code step
        CodePurpose purpose;
        CodeChannel codeChannel;
        string codeTo = "", sentTo = "", confirmTo;
        float resendAt;
        Text resendLabel;
        Button resendButton;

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
            if (tab == Tab.Games && gamesAt != GamesAt.List) { gamesAt = gamesAt == GamesAt.Report ? GamesAt.Game : GamesAt.List; Paint(); return true; }
            if (tab == Tab.Account && step != Step.Home) { step = Step.Home; error = null; Paint(); return true; }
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
            if (resendLabel != null && resendButton != null)
            {
                int left = Mathf.CeilToInt(resendAt - Time.unscaledTime);
                var text = Ui.Spaced(Lang.Upper(left > 0 ? Lang.F("Send again in {0} s", left) : Lang.T("Send again")), 1);
                if (resendLabel.text != text) resendLabel.text = text;
                resendButton.interactable = left <= 0 && !busy;
            }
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
            resendLabel = null; resendButton = null; plyLabel = null; movesText = null; view = null;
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
            if (step == Step.Code) { CodeStep(body); return; }
            if (step == Step.Email) { EmailStep(body); return; }
            if (step == Step.Change) { ChangeStep(body); return; }
            if (step == Step.Delete) { DeleteStep(body); return; }
            float lw = 800, rx = 44 + lw + 30, rw = W - rx - 44;
            if (acc == null)
            {
                var c = Card(body, "SignIn", 44, -30, lw, BodyH - 60, Lang.T("Sign up or sign in"));
                Para(c.transform, "Lead", Lang.T("No password: we send a 6-digit code. A new account starts with your phone number; your e-mail address follows."), 26, -60, lw - 52, 60);
                for (int i = 0; i < 2; i++)
                {
                    var ch = (CodeChannel)i;
                    Plate(c.transform, "Ch" + i, Lang.T(i == 0 ? "Phone" : "E-mail"), channel == ch, () => { channel = ch; error = null; Paint(); }, 26 + i * ((lw - 52) / 2 + 4), -132, (lw - 52) / 2 - 4, 54);
                }
                bool sms = channel == CodeChannel.Sms;
                Win.Caption(c.transform, "Cap", Lang.T(sms ? "Phone" : "E-mail"), 26, -204, 300);
                var field = sms
                    ? Field(c.transform, "Addr", phone, "+90 5xx xxx xx xx", 24, InputField.ContentType.Standard, 26, -232, lw - 52, v => phone = v)
                    : Field(c.transform, "Addr", email, "name@example.com", 120, InputField.ContentType.EmailAddress, 26, -232, lw - 52, v => email = v);
                if (sms) field.keyboardType = TouchScreenKeyboardType.PhonePad;
                Para(c.transform, "Hint", Lang.T(sms ? "With the country code, e.g. +90 532 123 45 67. One account per phone number." : "Signing in with e-mail works for an existing account only."), 26, -300, lw - 52, 50, 18, Win.Muted, FontStyle.Italic);
                ErrorLine(c.transform, 26, -356, lw - 300);
                Plate(c.transform, "Send", Lang.T("Send code"), true, () => Send(), lw - 26 - 240, -364, 240, 58, 17);
                if (sms) Para(c.transform, "Note", Lang.T("An unknown number opens a new account; a known one signs in."), 26, -440, lw - 52, 60, 18, Win.Muted, FontStyle.Italic);

                var why = Card(body, "Why", rx, -30, rw, BodyH - 60, Lang.T("Why an account?"));
                string[] lines = { "Ranked games and the ranked board", "Your rating and game archive on every device", "Block or report players", "Offline modes need no account" };
                for (int i = 0; i < lines.Length; i++) Para(why.transform, "Why" + i, "✓  " + Lang.T(lines[i]), 26, -66 - i * 40, rw - 52, 36);
                Plate(why.transform, "Export", Lang.T("Download my data"), false, Export, 26, -252, rw - 52);
                Plate(why.transform, "DelGuest", Lang.T("Delete my guest record on the server"), false, () =>
                    app.Confirm(Lang.T("Delete your guest record (name, games, rating) from the server? This device starts as a new guest."), Lang.T("Delete"), DeleteGuest), 26, -318, rw - 52, 54, 14);
                return;
            }
            var mine = Card(body, "Yours", 44, -30, lw, BodyH - 60, Lang.T("Your account"));
            Fact(mine.transform, 0, Lang.T("Phone"), acc.Phone, () => { step = Step.Change; changeChannel = CodeChannel.Sms; phone = "+90 "; error = null; Paint(); }, lw);
            Fact(mine.transform, 1, Lang.T("E-mail"), acc.Email, () => { step = Step.Change; changeChannel = CodeChannel.Email; email = ""; error = null; Paint(); }, lw);
            var since = acc.Since > 0 ? System.DateTimeOffset.FromUnixTimeMilliseconds(acc.Since).LocalDateTime.ToString("d MMMM yyyy", Lang.Tr ? new System.Globalization.CultureInfo("tr-TR") : System.Globalization.CultureInfo.InvariantCulture) : "";
            Fact(mine.transform, 2, Lang.T("Member since"), since, null, lw);
            Para(mine.transform, "Own", Lang.T("Only you see these addresses, and only partly. They are never shown to other players."), 26, -330, lw - 52, 60, 18, Win.Muted, FontStyle.Italic);
            ErrorLine(mine.transform, 26, -400, lw - 52);

            var dev = Card(body, "Devices", rx, -30, rw, BodyH - 60, Lang.T("Devices and data"));
            Plate(dev.transform, "Logout", Lang.T("Sign out on this device"), false, () => app.Confirm(Lang.T("Sign out on this device? You can sign in again with a code."), Lang.T("Sign out"), () => Logout(false)), 26, -70, rw - 52);
            Plate(dev.transform, "LogoutAll", Lang.T("Sign out everywhere"), false, () => app.Confirm(Lang.T("Sign out on every device, this one included?"), Lang.T("Sign out"), () => Logout(true)), 26, -136, rw - 52);
            Plate(dev.transform, "Export", Lang.T("Download my data"), false, Export, 26, -202, rw - 52);
            Plate(dev.transform, "Delete", Lang.T("Delete account"), false, () => { step = Step.Delete; error = null; Paint(); }, 26, -300, rw - 52, 50, 14);
        }

        void Fact(Transform parent, int i, string label, string value, UnityEngine.Events.UnityAction change, float w)
        {
            float y = -70 - i * 80;
            var row = Ui.Image(parent, "Fact" + i, Theme.Hex("#0a0705", 0.35f), Theme.Rounded);
            row.rectTransform.At(26, y, w - 52, 66, 0, 1);
            var l = Ui.Label(row.transform, "L", Ui.Spaced(Lang.Upper(label), 1), Theme.BodyBold, 14, Win.Muted, TextAnchor.MiddleLeft);
            l.rectTransform.At(20, 0, 170, 30, 0, 0.5f);
            var v = Ui.Label(row.transform, "V", value ?? "", Theme.Name, 22, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
            v.rectTransform.At(200, 0, w - 52 - 200 - 170, 30, 0, 0.5f);
            if (change == null) return;
            var b = Win.Plate(row.transform, "Change", Lang.T("Change"), false, change, 14);
            b.GetComponent<RectTransform>().At(-12, 0, 140, 46, 1, 0.5f);
        }

        void EmailStep(RectTransform body)
        {
            float w = 900, x = (W - w) / 2;
            var c = Card(body, "Email", x, -30, w, BodyH - 60, Lang.T("Now your e-mail address"));
            Para(c.transform, "Steps", "✓ " + Lang.T("Phone") + "     ›     2  " + Lang.T("E-mail"), 26, -60, w - 52, 30, 18, Win.GoldHi, FontStyle.Bold);
            Para(c.transform, "Lead", Lang.T("Your number is confirmed. Add the e-mail address for this account (one per account); it can also be used to sign in."), 26, -100, w - 52, 60);
            Win.Caption(c.transform, "Cap", Lang.T("E-mail"), 26, -176, 300);
            Field(c.transform, "Addr", email, "name@example.com", 120, InputField.ContentType.EmailAddress, 26, -204, w - 52, v => email = v);
            ErrorLine(c.transform, 26, -276, w - 52);
            Plate(c.transform, "Send", Lang.T("Send code"), true, () => Send(), w - 26 - 240, -340, 240, 58, 17);
            Plate(c.transform, "Over", Lang.T("Start over"), false, () => { step = Step.Home; error = null; Paint(); }, w - 26 - 240 - 16 - 200, -342, 200, 54);
        }

        void ChangeStep(RectTransform body)
        {
            float w = 900, x = (W - w) / 2;
            bool sms = changeChannel == CodeChannel.Sms;
            var c = Card(body, "Change", x, -30, w, BodyH - 60, Lang.T(sms ? "Change phone number" : "Change e-mail address"));
            Para(c.transform, "Lead", Lang.T(sms ? "A code goes to the new number, and a second one to your e-mail address to show it is you." : "A code goes to the new address, and a second one to your phone to show it is you."), 26, -64, w - 52, 60);
            Win.Caption(c.transform, "Cap", Lang.T(sms ? "New phone number" : "New e-mail address"), 26, -140, 400);
            var field = sms
                ? Field(c.transform, "Addr", phone, "+90 5xx xxx xx xx", 24, InputField.ContentType.Standard, 26, -168, w - 52, v => phone = v)
                : Field(c.transform, "Addr", email, "name@example.com", 120, InputField.ContentType.EmailAddress, 26, -168, w - 52, v => email = v);
            if (sms) field.keyboardType = TouchScreenKeyboardType.PhonePad;
            ErrorLine(c.transform, 26, -240, w - 52);
            Plate(c.transform, "Send", Lang.T("Send codes"), true, () => Send(), w - 26 - 240, -304, 240, 58, 17);
            Plate(c.transform, "Cancel", Lang.T("Cancel"), false, () => { step = Step.Home; error = null; Paint(); }, w - 26 - 240 - 16 - 200, -306, 200, 54);
        }

        void DeleteStep(RectTransform body)
        {
            float w = 900, x = (W - w) / 2;
            var c = Card(body, "Delete", x, -30, w, BodyH - 60, Lang.T("Delete the account"));
            string[] what = { "Your phone number, e-mail address and sessions are erased.", "You leave the boards; your rating is gone.", "Past games stay in your opponents' archives as \"Deleted player\".", "The number and the address can open a new account later." };
            for (int i = 0; i < what.Length; i++) Para(c.transform, "W" + i, "•  " + Lang.T(what[i]), 26, -66 - i * 38, w - 52, 36);
            Para(c.transform, "Lead", Lang.T("To be sure it is you, we send a code to your phone and one to your e-mail."), 26, -230, w - 52, 56, 20, Win.GoldHi);
            ErrorLine(c.transform, 26, -296, w - 52);
            Plate(c.transform, "Send", Lang.T("Send codes"), true, () => Send(), w - 26 - 240, -360, 240, 58, 17);
            Plate(c.transform, "Cancel", Lang.T("Cancel"), false, () => { step = Step.Home; error = null; Paint(); }, w - 26 - 240 - 16 - 200, -362, 200, 54);
        }

        void CodeStep(RectTransform body)
        {
            float w = 1000, x = (W - w) / 2;
            string title = purpose switch
            {
                CodePurpose.Signup => "Confirm your e-mail address",
                CodePurpose.Change => "Confirm the change",
                CodePurpose.Delete => "Confirm deleting the account",
                _ => "Enter the code",
            };
            var c = Card(body, "Code", x, -30, w, BodyH - 60, Lang.T(title));
            Para(c.transform, "Sent", confirmTo != null ? Lang.F("We sent one code to {0} and another to {1}.", sentTo, confirmTo) : Lang.F("We sent a 6-digit code to {0}.", sentTo), 26, -62, w - 52, 56);
            float y = -122;
            if (confirmTo != null)
            {
                float hw = (w - 52 - 20) / 2;
                Win.Caption(c.transform, "Cap1", Lang.F("Code sent to {0}", sentTo), 26, y, hw);
                Field(c.transform, "Code", code, "• • • • • •", 6, InputField.ContentType.IntegerNumber, 26, y - 28, hw, v => code = v);
                Win.Caption(c.transform, "Cap2", Lang.F("Code sent to {0}", confirmTo), 26 + hw + 20, y, hw);
                Field(c.transform, "Code2", confirmCode, "• • • • • •", 6, InputField.ContentType.IntegerNumber, 26 + hw + 20, y - 28, hw, v => confirmCode = v);
            }
            else
            {
                Win.Caption(c.transform, "Cap", Lang.T("Code"), 26, y, 300);
                var f = Field(c.transform, "Code", code, "• • • • • •", 6, InputField.ContentType.IntegerNumber, 26, y - 28, w - 52, v => code = v);
                f.textComponent.alignment = TextAnchor.MiddleCenter;
                ((Text)f.placeholder).alignment = TextAnchor.MiddleCenter;
            }
            Para(c.transform, "Hint", Lang.T("The code works for 10 minutes and allows 5 tries. Never share it."), 26, y - 100, w - 52, 30, 18, Win.Muted, FontStyle.Italic);
            ErrorLine(c.transform, 26, y - 140, w - 52);
            Plate(c.transform, "Verify", Lang.T("Confirm"), true, Verify, w - 26 - 220, y - 210, 220, 58, 17);
            resendButton = Plate(c.transform, "Resend", Lang.T("Send again"), false, Resend, w - 26 - 220 - 16 - 280, y - 212, 280, 54, 15);
            resendLabel = resendButton.GetComponentInChildren<Text>();
            Plate(c.transform, "Over", Lang.T("Start over"), false, () => { step = Step.Home; error = null; code = confirmCode = ""; Paint(); }, w - 26 - 220 - 16 - 280 - 16 - 220, y - 212, 220, 54, 15);
        }

        // ───────────────────────── account actions ─────────────────────────

        void Submit()
        {
            if (busy) return;
            if (step == Step.Code) Verify();
            else if (step != Step.Delete) Send();
        }

        async void Send()
        {
            if (busy || net == null) return;
            CodePurpose p; CodeChannel ch; string to;
            switch (step)
            {
                case Step.Home: p = CodePurpose.Login; ch = channel; to = channel == CodeChannel.Sms ? phone : email; break;
                case Step.Email: p = CodePurpose.Signup; ch = CodeChannel.Email; to = email; break;
                case Step.Change: p = CodePurpose.Change; ch = changeChannel; to = changeChannel == CodeChannel.Sms ? phone : email; break;
                case Step.Delete: p = CodePurpose.Delete; ch = CodeChannel.Sms; to = ""; break;
                default: return;
            }
            Busy(true);
            var (r, sent) = await net.RequestCode(p, ch, to, Lang.Code);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            purpose = p; codeChannel = ch; codeTo = to;
            sentTo = sent.To; confirmTo = sent.ConfirmTo;
            resendAt = Time.unscaledTime + sent.ResendMs / 1000f;
            code = confirmCode = "";
            step = Step.Code;
            Paint();
        }

        async void Resend()
        {
            if (busy || net == null || step != Step.Code) return;
            Busy(true);
            var (r, sent) = await net.RequestCode(purpose, codeChannel, codeTo, Lang.Code);
            Busy(false);
            if (root == null) return;
            if (!r.Ok) { Fail(r); return; }
            resendAt = Time.unscaledTime + sent.ResendMs / 1000f;
            error = null;
            app.Toast(Lang.T("A new code is on its way."));
            Paint();
        }

        async void Verify()
        {
            if (busy || net == null || step != Step.Code) return;
            Busy(true);
            var (r, outcome) = await net.Verify(purpose, codeChannel, codeTo, code, confirmTo != null ? confirmCode : null, Lang.Code);
            Busy(false);
            if (root == null) return;
            code = confirmCode = "";
            if (!r.Ok) { Fail(r); return; }
            error = null;
            if (outcome == "next") { step = Step.Email; Paint(); return; }
            step = Step.Home;
            app.Toast(Lang.T(outcome switch
            {
                "signed_in" => "Signed in. Welcome back!",
                "account_created" => "Your account is ready.",
                "deleted" => "Your account was deleted.",
                _ => "Saved.",
            }));
            Paint();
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
            var r = await net.DeleteGuest();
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
            if (e == "invalid_code" && r.AttemptsLeft >= 0) return Lang.F("Wrong code. {0} tries left.", r.AttemptsLeft);
            if (e == "too_soon" && r.RetryMs > 0) return Lang.F("Please wait {0} seconds before asking again.", Mathf.CeilToInt(r.RetryMs / 1000f));
            return Lang.T(e switch
            {
                "network" or "no_server" => "The server cannot be reached. Check your connection.",
                "no_session" => "The connection to the server is not ready yet. Try again in a moment.",
                "invalid_phone" => "That is not a mobile number. Write it with the country code, e.g. +90 532 123 45 67.",
                "invalid_email" => "That is not an e-mail address.",
                "sms_country" => "SMS codes cannot be sent to this country yet.",
                "too_soon" => "Please wait a little before asking again.",
                "rate_limited" => "Too many attempts. Try again later.",
                "accounts_busy" => "Codes cannot be sent right now. Try again later.",
                "accounts_unavailable" => "Accounts are not available on this server.",
                "delivery_failed" => "The code could not be sent. Check the address and try again.",
                "invalid_code" => "Wrong or expired code.",
                "too_many_attempts" => "Too many wrong tries. Ask for a new code.",
                "signup_expired" => "That took too long. Start again with your phone number.",
                "email_taken" => "This e-mail address belongs to another account.",
                "phone_taken" => "This number belongs to another account.",
                "same_address" => "That is already your address.",
                "no_account" => "There is no account with this e-mail address. Start with your phone number to open one.",
                "already_signed_in" => "You are already signed in.",
                "finish_match_first" => "Finish (or leave) your current online game first.",
                "account_required" => "This needs an account.",
                "codes_required" => "An account is deleted with codes.",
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

        async void Open(ArchivedGame g)
        {
            if (busy) return;
            Busy(true);
            var (r, full) = await net.Archived(g.Id);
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
            gamesAt = GamesAt.Game;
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
            Plate(side, "Pgn", Lang.T("Copy PGN"), true, () => { GUIUtility.systemCopyBuffer = game.Pgn(Store.Profile.DisplayName); app.Toast(Lang.T("PGN copied to the clipboard")); }, 0, -460, pw, 54);
            Plate(side, "List", Lang.T("All games"), false, () => { gamesAt = GamesAt.List; error = null; Paint(); }, pw + 12, -460, pw, 54);
            if (!game.OpponentDeleted)
            {
                Plate(side, "Block", Lang.T("Block"), false, () => app.Confirm(Lang.F("Block {0}? You will not meet in the queue, their invites and watch codes will not work for you, and their quick phrases will not reach you.", game.Opponent.Name), Lang.T("Block"), Block), 0, -526, pw, 54);
                Plate(side, "Report", Lang.T("Report"), false, () => { gamesAt = GamesAt.Report; error = null; Paint(); }, pw + 12, -526, pw, 54);
            }
            Show(ply);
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
