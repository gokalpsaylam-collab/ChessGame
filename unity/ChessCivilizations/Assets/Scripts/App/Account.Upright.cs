// Account window, upright phone form (unity/PHONE-LAYOUT.md): the three tabs as plates under the head, then one
// scrolling column for each tab and step. The forms, requests and texts are the landscape form's (AccountScreen.cs).
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class AccountScreen
    {
        const float PW = Boot.PortraitW, Pad = Win.PPad, Inner = PW - 2 * Pad;
        ScrollRect uprightScroll;
        float keepScroll = -1;

        void PaintUpright()
        {
            float keep = uprightScroll != null ? uprightScroll.verticalNormalizedPosition : -1;
            var f = Win.Build(root, Lang.T("Account"), Lang.T("Online identity"), Lang.T("Account"), () => app.Show(ScreenId.Menu));
            var acc = net?.Account;
            if (acc != null) Win.Status(f, Lang.T("Signed in"), Store.Profile.DisplayName);
            else Win.Status(f, Lang.T("Playing as a guest"), Lang.T("Sign up to keep your rating on every device"));
            Win.Actions(f, (Lang.T("Back"), false, () => app.Show(BackTo)));

            // tabs
            string[] names = { Lang.T("Account"), Lang.T("Game archive"), Lang.T("Blocked") };
            float tw = (Inner - 20) / 3;
            for (int i = 0; i < 3; i++)
            {
                int k = i;
                var b = Win.Plate(f.Body, "Tab" + i, names[i], (int)tab == i, () =>
                {
                    if (busy) return;
                    tab = (Tab)k; error = null; keepScroll = -1;
                    Paint();
                    Load();
                }, 16);
                b.GetComponent<RectTransform>().At(Pad + i * (tw + 10), -14, tw, 64, 0, 1);
            }
            const float top = 90;
            var c = Win.BodyScroll(f, out uprightScroll, top);
            float y = -12;
            if (!Net.Configured)
                y = UCentre(c, y, Lang.T("Online play is off"), Lang.T("Set the game server in Settings to use an account."));
            else if (tab == Tab.Account) y = UAccount(c, y, acc);
            else if (tab == Tab.Games) y = UGames(c, y);
            else y = UBlocked(c, y);
            Win.EndScroll(c, y);
            if (keepScroll >= 0 && keep >= 0) uprightScroll.verticalNormalizedPosition = keep;
            keepScroll = 0;
            if (view != null) Show(ply);
        }

        float UCentre(RectTransform c, float y, string title, string sub)
        {
            var t = Ui.Label(c, "Title", title, Theme.Display, 30, Win.Ivory, TextAnchor.MiddleCenter);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.rectTransform.At(0, y - 60, Inner, 90, 0.5f, 1);
            y -= 160;
            if (!string.IsNullOrEmpty(sub))
            {
                var s = Ui.Label(c, "Sub", sub, Theme.Name, L.Small, Win.Muted, TextAnchor.UpperCenter);
                s.horizontalOverflow = HorizontalWrapMode.Wrap;
                s.rectTransform.At(0, y, Inner, 110, 0.5f, 1);
                y -= 120;
            }
            return y;
        }

        InputField UField(Transform c, string name, string val, string placeholder, int limit, InputField.ContentType type, float y, System.Action<string> set)
        {
            var field = Field(c, name, val, placeholder, limit, type, Pad, y, Inner, set);
            field.GetComponent<RectTransform>().sizeDelta = new Vector2(Inner, L.Touch);
            field.textComponent.fontSize = L.Body + 2;
            ((Text)field.placeholder).fontSize = L.Small;
            return field;
        }

        float UCaption(Transform c, string text, float y)
        {
            var l = Ui.Label(c, "Cap" + text, Ui.Spaced(Lang.Upper(text), 1), Theme.BodyBold, L.Min, Win.Muted, TextAnchor.MiddleLeft);
            l.rectTransform.At(Pad, y, Inner, 28, 0, 1);
            return y - 34;
        }

        float UError(Transform c, float y)
        {
            if (string.IsNullOrEmpty(error)) return y;
            return Win.Para(c, "Error", error, Pad, y, Inner, L.Small, Theme.Danger, FontStyle.Bold) - 4;
        }

        Button UPlate(Transform c, string name, string label, bool gold, UnityEngine.Events.UnityAction act, float y, float x = Pad, float w = Inner, int size = 17)
            => Plate(c, name, label, gold, act, x, y, w, L.Touch, size);

        // ───────────────────────── account tab ─────────────────────────

        float UAccount(RectTransform c, float y, AccountInfo acc)
        {
            if (step == Step.Contact) return UContact(c, y);
            if (step == Step.Password) return UPassword(c, y);
            if (step == Step.Delete) return UDelete(c, y);
            if (step == Step.Reset) return UReset(c, y);
            float half = (Inner - 10) / 2;
            if (acc == null)
            {
                bool up = signUp;
                y = Win.PSection(c, Lang.T("Sign up or sign in"), y);
                y = Win.Para(c, "Lead", Lang.T(up ? "Write your e-mail address and your phone number and choose a password. Your progress and rating move to the account; you can sign in with either." : "Sign in with the e-mail address or phone number of your account and its password."), Pad, y, Inner, L.Small, Win.Text) - 4;
                for (int i = 0; i < 2; i++)
                {
                    bool m = i == 0;
                    UPlate(c, "Mode" + i, Lang.T(m ? "Sign up" : "Sign in"), up == m, () => { signUp = m; error = null; keepScroll = 0; Paint(); if (!m) CheckReset(); }, y, Pad + i * (half + 10), half);
                }
                y -= L.Touch + 18;
                y = UCaption(c, Lang.T(up ? "E-mail" : "E-mail or phone"), y);
                var idField = UField(c, "Id", id, up ? "name@example.com" : "name@example.com · 0532 123 45 67", 254, InputField.ContentType.EmailAddress, y, v => id = v);
                idField.keyboardType = TouchScreenKeyboardType.EmailAddress;
                y -= L.Touch + 8;
                if (up)
                {
                    // sign-up needs the phone number too (signing in takes either)
                    y = UCaption(c, Lang.T("Phone"), y - 6);
                    var phoneField = UField(c, "Phone", phone, "0532 123 45 67", 32, InputField.ContentType.Standard, y, v => phone = v);
                    phoneField.keyboardType = TouchScreenKeyboardType.PhonePad;
                    y -= L.Touch + 8;
                }
                if (up) y = Win.Para(c, "IdHint", Lang.T("One account per e-mail address and per phone number. Phone: 0532 123 45 67 or +90 532 123 45 67."), Pad, y, Inner, L.Min, Win.Muted, FontStyle.Italic);
                y = UCaption(c, Lang.T("Password"), y - 6);
                UField(c, "Pw", password, "", 128, InputField.ContentType.Password, y, v => { password = v; if (submit != null) submit.interactable = !busy && password.Length >= NetClient.MinPassword; });
                y -= L.Touch + 8;
                y = Win.Para(c, "PwNote", up ? Lang.T("At least 8 characters.") : Lang.T("Signing in puts this device's guest progress aside; it comes back when you sign out.") + (resetOk == true ? "" : " " + Lang.T("Forgot your password? Write to support from your account's e-mail address or phone.")), Pad, y, Inner, L.Min, Win.Muted, FontStyle.Italic);
                y = UError(c, y);
                if (up) y = Win.Para(c, "Consent", Lang.T("By creating an account you accept the terms of use and confirm you have read the privacy policy."), Pad, y, Inner, L.Min, Win.Muted, FontStyle.Italic);
                submit = UPlate(c, "Submit", Lang.T(up ? "Create account" : "Sign in"), true, () => Submit(), y - 4, size: 18);
                submit.interactable = !busy && password.Length >= NetClient.MinPassword;
                y -= L.Touch + 10;
                if (!up && resetOk == true) { UPlate(c, "Forgot", Lang.T("Forgot your password?"), false, () => { keepScroll = -1; OpenReset(); }, y - 4, size: L.Min); y -= L.Touch + 10; }
                y -= 20;

                y = Win.PSection(c, Lang.T("Why an account?"), y);
                string[] lines = { "Ranked games and the ranked board", "Your progress, rating and game archive on every device", "Block or report players", "Offline modes need no account" };
                for (int i = 0; i < lines.Length; i++) y = Win.Para(c, "Why" + i, "✓  " + Lang.T(lines[i]), Pad, y, Inner, L.Small, Win.Text);
                y -= 8;
                UPlate(c, "Export", Lang.T("Download my data"), false, Export, y); y -= L.Touch + 10;
                UPlate(c, "DelGuest", Lang.T("Delete my guest record on the server"), false, () =>
                    app.Confirm(Lang.T("Delete your guest record (name, games, rating) from the server? This device starts as a new guest."), Lang.T("Delete"), DeleteGuest), y, size: 15);
                y -= L.Touch + 10;
                // privacy, support, terms: one size, one column
                UPlate(c, "Privacy", Lang.T("Privacy policy"), false, () => app.OpenLegal(LegalPage.Privacy), y, Pad, Inner, L.Min);
                y -= L.Touch + 10;
                UPlate(c, "Support", Lang.T("Support and contact"), false, () => app.OpenLegal(LegalPage.Support), y, Pad, Inner, L.Min);
                y -= L.Touch + 10;
                UPlate(c, "Terms", Lang.T("Terms of use"), false, () => app.OpenLegal(LegalPage.Terms), y, Pad, Inner, L.Min);
                return y - L.Touch - 10;
            }
            y = Win.PSection(c, Lang.T("Your account"), y);
            y = UFact(c, y, Lang.T("E-mail"), acc.Email, () => OpenContact(ContactKind.Email));
            y = UFact(c, y, Lang.T("Phone"), acc.Phone, () => OpenContact(ContactKind.Phone));
            var since = acc.Since > 0 ? System.DateTimeOffset.FromUnixTimeMilliseconds(acc.Since).LocalDateTime.ToString("d MMMM yyyy", Lang.Tr ? new System.Globalization.CultureInfo("tr-TR") : System.Globalization.CultureInfo.InvariantCulture) : "";
            y = UFact(c, y, Lang.T("Member since"), since, null);
            y = Win.Para(c, "Own", Lang.T("Your progress is saved to your account and comes with you to every device.") + " " + Lang.T("Only you see these addresses, and only partly. They are never shown to other players."), Pad, y - 4, Inner, L.Min, Win.Muted, FontStyle.Italic);
            y = UError(c, y) - 10;

            y = Win.PSection(c, Lang.T("Devices and data"), y);
            UPlate(c, "Password", Lang.T("Change password"), false, () => { step = Step.Password; password = newPassword = ""; error = null; keepScroll = -1; Paint(); }, y); y -= L.Touch + 10;
            UPlate(c, "Logout", Lang.T("Sign out on this device"), false, () => app.Confirm(Lang.T("Sign out on this device? Your progress stays with the account; this device goes back to its guest."), Lang.T("Sign out"), () => Logout(false)), y); y -= L.Touch + 10;
            UPlate(c, "LogoutAll", Lang.T("Sign out everywhere"), false, () => app.Confirm(Lang.T("Sign out on every device, this one included?"), Lang.T("Sign out"), () => Logout(true)), y); y -= L.Touch + 10;
            UPlate(c, "Export", Lang.T("Download my data"), false, Export, y); y -= L.Touch + 26;
            UPlate(c, "Delete", Lang.T("Delete account"), false, () => { step = Step.Delete; password = ""; error = null; keepScroll = -1; Paint(); }, y, size: 15);
            return y - L.Touch - 10;
        }

        float UFact(Transform c, float y, string label, string val, UnityEngine.Events.UnityAction change)
        {
            var row = Ui.Image(c, "Fact" + label, Theme.Hex("#0a0705", 0.35f), Theme.Rounded);
            row.rectTransform.At(Pad, y, Inner, 92, 0, 1);
            var l = Ui.Label(row.transform, "L", Ui.Spaced(Lang.Upper(label), 1), Theme.BodyBold, L.Min, Win.Muted, TextAnchor.MiddleLeft);
            l.rectTransform.At(18, -10, Inner - 36, 28, 0, 1);
            bool none = val == null;
            var v = Ui.Label(row.transform, "V", none ? Lang.T("Not added") : val, Theme.Name, L.Body, none ? Win.Muted : Win.Ivory, TextAnchor.MiddleLeft, none ? FontStyle.Italic : FontStyle.Bold);
            v.rectTransform.At(18, -44, Inner - 36 - (change != null ? 150 : 0), 34, 0, 1);
            if (change != null)
            {
                var b = Win.Plate(row.transform, "Change", Lang.T(none ? "Add" : "Change"), false, change, L.Min);
                b.GetComponent<RectTransform>().At(-12, 0, 136, 60, 1, 0.5f);
                b.interactable = !busy;
            }
            return y - 102;
        }

        float UStepFoot(Transform c, float y, string go, bool danger, UnityEngine.Events.UnityAction act)
        {
            float half = (Inner - 10) / 2;
            UPlate(c, "Cancel", Lang.T("Cancel"), false, Home, y, Pad, half);
            UPlate(c, "Save", go, true, act, y, Pad + half + 10, half, L.Min);
            return y - L.Touch - 10;
        }

        float UContact(Transform c, float y)
        {
            bool phone = contactKind == ContactKind.Phone;
            bool has = (phone ? net?.Account?.Phone : net?.Account?.Email) != null;
            y = Win.PSection(c, Lang.T(phone ? (has ? "Change phone number" : "Add a phone number") : (has ? "Change e-mail address" : "Add an e-mail address")), y);
            y = Win.Para(c, "Lead", Lang.T(phone ? "You can sign in with this number too. One account per number." : "You can sign in with this address too. One account per address.") + " " + Lang.T("Your password confirms the change."), Pad, y, Inner, L.Small, Win.Text) - 6;
            y = UCaption(c, Lang.T(phone ? "New phone number" : "New e-mail address"), y);
            var field = phone
                ? UField(c, "Value", value, "0532 123 45 67", 24, InputField.ContentType.Standard, y, v => value = v)
                : UField(c, "Value", value, "name@example.com", 254, InputField.ContentType.EmailAddress, y, v => value = v);
            field.keyboardType = phone ? TouchScreenKeyboardType.PhonePad : TouchScreenKeyboardType.EmailAddress;
            y = UCaption(c, Lang.T("Current password"), y - L.Touch - 14);
            UField(c, "Pw", password, "", 128, InputField.ContentType.Password, y, v => password = v);
            y = UError(c, y - L.Touch - 12);
            return UStepFoot(c, y - 8, Lang.T("Save"), false, () => Submit());
        }

        float UPassword(Transform c, float y)
        {
            y = Win.PSection(c, Lang.T("Change password"), y);
            y = Win.Para(c, "Lead", Lang.T("Your other devices will have to sign in again with the new password."), Pad, y, Inner, L.Small, Win.Text) - 6;
            y = UCaption(c, Lang.T("Current password"), y);
            UField(c, "Pw", password, "", 128, InputField.ContentType.Password, y, v => password = v);
            y = UCaption(c, Lang.T("New password"), y - L.Touch - 14);
            UField(c, "New", newPassword, "", 128, InputField.ContentType.Password, y, v => newPassword = v);
            y = Win.Para(c, "Hint", Lang.T("At least 8 characters."), Pad, y - L.Touch - 8, Inner, L.Min, Win.Muted, FontStyle.Italic);
            y = UError(c, y);
            return UStepFoot(c, y - 8, Lang.T("Save"), false, () => Submit());
        }

        float UReset(Transform c, float y)
        {
            y = Win.PSection(c, Lang.T("Reset your password"), y);
            StepDots(c, Pad + Inner - 70, y + 52, 28);
            if (!resetSent)
            {
                y = Win.Para(c, "Lead", Lang.T("Type your account's e-mail address. We will send a 6-digit code to it."), Pad, y, Inner, L.Small, Win.Text) - 6;
                y = UCaption(c, Lang.T("E-mail"), y);
                var f = UField(c, "Id", id, "name@example.com", 254, InputField.ContentType.EmailAddress, y, v => id = v);
                f.keyboardType = TouchScreenKeyboardType.EmailAddress;
                y = UError(c, y - L.Touch - 12);
                UPlate(c, "Send", Lang.T("Send code"), true, () => Submit(), y - 4, size: 18);
                y -= L.Touch + 14;
                UPlate(c, "Back", Lang.T("Back to sign in"), false, Home, y, size: L.Min);
                y -= L.Touch + 14;
                return Win.Para(c, "Phone", Lang.T("Signed up with a phone number only? Write to support from that phone."), Pad, y, Inner, L.Min, Win.Muted, FontStyle.Italic) - 10;
            }
            y = Win.Para(c, "Lead", Lang.F("If {0} belongs to an account, the code is on its way. It works for 15 minutes; check your spam folder too.", id.Trim()), Pad, y, Inner, L.Small, Win.Text) - 6;
            y = UCaption(c, Lang.T("Code"), y);
            var cf = UField(c, "Code", code, "123456", 7, InputField.ContentType.IntegerNumber, y, v => code = v);
            cf.textComponent.fontSize = L.Body + 10;
            cf.textComponent.alignment = TextAnchor.MiddleCenter;
            ((Text)cf.placeholder).alignment = TextAnchor.MiddleCenter;
            y = UCaption(c, Lang.T("New password"), y - L.Touch - 14);
            UField(c, "New", newPassword, "", 128, InputField.ContentType.Password, y, v => newPassword = v);
            y = Win.Para(c, "Hint", Lang.T("At least 8 characters."), Pad, y - L.Touch - 8, Inner, L.Min, Win.Muted, FontStyle.Italic);
            y = UError(c, y);
            UPlate(c, "Confirm", Lang.T("Change password"), true, () => Submit(), y - 4, size: 18);
            y -= L.Touch + 14;
            float half = (Inner - 10) / 2;
            UPlate(c, "Again", Lang.T("Send a new code"), false, SendResetCode, y, Pad, half, L.Min);
            UPlate(c, "Back", Lang.T("Back to sign in"), false, Home, y, Pad + half + 10, half, L.Min);
            return y - L.Touch - 10;
        }

        float UDelete(Transform c, float y)
        {
            y = Win.PSection(c, Lang.T("Delete the account"), y);
            string[] what = { "Your addresses, password, saved progress and sessions are erased.", "You leave the boards; your rating is gone.", "Past games stay in your opponents' archives as \"Deleted player\".", "The number and the address can open a new account later." };
            for (int i = 0; i < what.Length; i++) y = Win.Para(c, "W" + i, "•  " + Lang.T(what[i]), Pad, y, Inner, L.Small, Win.Text);
            y = UCaption(c, Lang.T("Your password, to confirm"), y - 8);
            UField(c, "Pw", password, "", 128, InputField.ContentType.Password, y, v => password = v);
            y = UError(c, y - L.Touch - 12);
            return UStepFoot(c, y - 8, Lang.T("Delete account"), true, () => app.Confirm(Lang.T("Delete the account for good? This cannot be undone."), Lang.T("Delete"), DeleteNow));
        }

        // ───────────────────────── archive ─────────────────────────

        float UGames(RectTransform c, float y)
        {
            if (gamesAt == GamesAt.Game && game != null) return UReplay(c, y);
            if (gamesAt == GamesAt.Report && game != null) return UReport(c, y);
            if (!gamesLoaded)
            {
                y = UCentre(c, y, Lang.T(busy ? "Loading…" : "Game archive"), error ?? "");
                if (!busy && error != null) { UPlate(c, "Retry", Lang.T("Try again"), true, Load, y); y -= L.Touch + 10; }
                return y;
            }
            const string keep = "Finished online games are kept for 12 months; only you and your opponent can open them.";
            if (games.Count == 0) return UCentre(c, y, Lang.T("No finished online games yet."), Lang.T(keep));
            y = Win.Para(c, "Note", Lang.T(keep), Pad, y, Inner, L.Min, Win.Muted, FontStyle.Italic) - 4;
            var culture = Lang.Tr ? new System.Globalization.CultureInfo("tr-TR") : System.Globalization.CultureInfo.InvariantCulture;
            for (int i = 0; i < games.Count; i++)
            {
                var g = games[i];
                var row = Win.Plate(c, "Game" + i, "", false, () => Open(g), L.Min);
                row.GetComponent<RectTransform>().At(Pad, y, Inner, 112, 0, 1);
                row.interactable = !busy;
                var badge = Ui.Image(row.transform, "Badge", g.Outcome == "win" ? Win.Gold : g.Outcome == "loss" ? Theme.Hex("#7a2a24") : Theme.Hex("#4b433a"), Theme.Rounded);
                badge.rectTransform.At(16, -16, 120, 34, 0, 1);
                var bt = Ui.Label(badge.transform, "T", Ui.Spaced(Lang.Upper(ResultWord(g)), 1), Theme.BodyBold, L.Min - 2, g.Outcome == "win" ? Win.Ink : Win.Ivory, TextAnchor.MiddleCenter);
                bt.rectTransform.Fill();
                var name = Ui.Label(row.transform, "Name", g.OpponentDeleted ? Lang.T("Deleted player") : g.Opponent.Name, Theme.Name, L.Body, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
                name.rectTransform.At(150, -14, Inner - 150 - 150, 38, 0, 1);
                var date = Ui.Label(row.transform, "Date", System.DateTimeOffset.FromUnixTimeMilliseconds(g.EndedAt).LocalDateTime.ToString("d MMM yyyy", culture), Theme.Name, L.Min, Win.Muted, TextAnchor.MiddleRight);
                date.rectTransform.At(-16, -14, 140, 38, 1, 1);
                var meta = Ui.Label(row.transform, "Meta", Meta(g), Theme.BodyBold, L.Min - 4, Win.Muted, TextAnchor.MiddleLeft);
                meta.rectTransform.At(16, -64, Inner - 32 - 90, 32, 0, 1);
                if (g.RatingBefore.HasValue && g.RatingAfter.HasValue)
                {
                    int diff = g.RatingAfter.Value - g.RatingBefore.Value;
                    var rd = Ui.Label(row.transform, "Rating", (diff >= 0 ? "+" : "") + diff, Theme.BodyBold, L.Small, diff >= 0 ? Theme.Hex("#9fd08a") : Theme.Danger, TextAnchor.MiddleRight);
                    rd.rectTransform.At(-16, -64, 90, 32, 1, 1);
                }
                y -= 122;
            }
            if (gamesMore) { UPlate(c, "More", Lang.T("Older games"), false, More, y); y -= L.Touch + 10; }
            return y;
        }

        float UReplay(RectTransform c, float y)
        {
            var head = Ui.Label(c, "Head", (game.OpponentDeleted ? Lang.T("Deleted player") : game.Opponent.Name) + "  ·  " + ResultWord(game), Theme.Name, 28, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
            head.rectTransform.At(Pad, y, Inner, 40, 0, 1);
            var meta = Ui.Label(c, "Meta", Meta(game), Theme.BodyBold, L.Min - 2, Win.Muted, TextAnchor.MiddleLeft);
            meta.rectTransform.At(Pad, y - 42, Inner, 28, 0, 1);
            y -= 80;

            var holder = Ui.Rect("BoardHolder", c).At(Pad, y, Inner, Inner, 0, 1);
            var look = Store.Profile.look;
            view = BoardView.Create(holder, Inner, look.board, Looks.PieceSet(look), game.You == "b" ? Side.Black : Side.White);
            view.SetInteractive(false);
            y -= Inner + 14;

            float bw = 92;
            UPlate(c, "First", "«", false, () => Show(0), y, Pad, bw, 26);
            UPlate(c, "Prev", "‹", false, () => Show(ply - 1), y, Pad + bw + 8, bw, 26);
            plyLabel = Ui.Label(c, "Ply", "", Theme.BodyBold, L.Small, Win.Muted, TextAnchor.MiddleCenter);
            plyLabel.rectTransform.At(Pad + 2 * (bw + 8), y, Inner - 4 * (bw + 8) + 8, L.Touch, 0, 1);
            UPlate(c, "Next", "›", false, () => Show(ply + 1), y, Pad + Inner - 2 * bw - 8, bw, 26);
            UPlate(c, "Last", "»", false, () => Show(positions.Count - 1), y, Pad + Inner - bw, bw, 26);
            y -= L.Touch + 12;

            var well = Win.Well(c, "Moves");
            well.rectTransform.At(Pad, y, Inner, 250, 0, 1);
            movesText = Ui.Label(well.transform, "Text", "", Theme.Name, L.Small, Win.Text, TextAnchor.UpperLeft);
            movesText.rectTransform.Fill(18, 14, 18, 14);
            movesText.horizontalOverflow = HorizontalWrapMode.Wrap;
            movesText.verticalOverflow = VerticalWrapMode.Truncate;
            movesText.supportRichText = true;
            y -= 262;

            y = UError(c, y);
            float half = (Inner - 10) / 2;
            if (positions.Count >= 3) { UPlate(c, "Analyse", Lang.T("Analyse the game"), true, Analyse, y); y -= L.Touch + 10; }
            UPlate(c, "Pgn", Lang.T("Copy PGN"), positions.Count < 3, () => { GUIUtility.systemCopyBuffer = game.Pgn(Store.Profile.DisplayName); app.Toast(Lang.T("PGN copied to the clipboard")); }, y, Pad, half);
            UPlate(c, "List", Lang.T("All games"), false, () => { gamesAt = GamesAt.List; error = null; keepScroll = -1; Paint(); if (!gamesLoaded) Load(); }, y, Pad + half + 10, half);
            y -= L.Touch + 10;
            if (!game.OpponentDeleted)
            {
                UPlate(c, "Block", Lang.T("Block"), false, () => app.Confirm(Lang.F("Block {0}? You will not meet in the queue, their invites and watch codes will not work for you, and their quick phrases will not reach you.", game.Opponent.Name), Lang.T("Block"), Block), y, Pad, half);
                UPlate(c, "Report", Lang.T("Report"), false, () => { gamesAt = GamesAt.Report; error = null; keepScroll = -1; Paint(); }, y, Pad + half + 10, half);
                y -= L.Touch + 10;
            }
            return y;
        }

        float UReport(RectTransform c, float y)
        {
            y = Win.PSection(c, Lang.F("Report {0}", game.Opponent.Name), y);
            y = UCaption(c, Lang.T("What happened?"), y);
            string[] labels = { "Cheating (engine help)", "Abusive behaviour", "Offensive name", "Something else" };
            for (int i = 0; i < Reasons.Length; i++)
            {
                var reason = Reasons[i];
                UPlate(c, "R" + reason, Lang.T(labels[i]), reportReason == reason, () => { reportReason = reason; Paint(); }, y, size: 16);
                y -= L.Touch + 8;
            }
            UPlate(c, "AlsoBlock", (reportBlock ? "✓  " : "") + Lang.T("Also block this player"), reportBlock, () => { reportBlock = !reportBlock; Paint(); }, y - 8, size: 16);
            y -= L.Touch + 18;
            y = Win.Para(c, "Note", Lang.T("The report goes to the moderators with this game. The player is not told who reported them."), Pad, y, Inner, L.Min, Win.Muted, FontStyle.Italic);
            y = UError(c, y);
            float half = (Inner - 10) / 2;
            UPlate(c, "Cancel", Lang.T("Cancel"), false, () => { gamesAt = GamesAt.Game; error = null; keepScroll = -1; Paint(); }, y - 8, Pad, half);
            UPlate(c, "Send", Lang.T("Send report"), true, SendReport, y - 8, Pad + half + 10, half);
            return y - L.Touch - 18;
        }

        // ───────────────────────── blocked ─────────────────────────

        float UBlocked(RectTransform c, float y)
        {
            if (blocked == null) return UCentre(c, y, Lang.T(busy ? "Loading…" : "Blocked"), error ?? "");
            y = Win.Para(c, "Note", Lang.T("Blocked players do not meet you in the queue, cannot join your rooms or watch your games, and their phrases do not reach you."), Pad, y, Inner, L.Min, Win.Muted, FontStyle.Italic) - 4;
            if (blocked.Count == 0) return UCentre(c, y, Lang.T("You have not blocked anyone."), "");
            for (int i = 0; i < blocked.Count; i++)
            {
                var p = blocked[i];
                var row = Ui.Image(c, "Row" + i, Theme.Hex("#0a0705", 0.35f), Theme.Rounded);
                row.rectTransform.At(Pad, y, Inner, 88, 0, 1);
                var civ = System.Array.Find(Catalog.Civs, cv => cv.Key == p.Civ);
                if (civ != null)
                {
                    var em = Ui.Picture(row.transform, "Emblem", Theme.Emblem(civ.Id));
                    em.rectTransform.At(14, 0, 52, 52, 0, 0.5f);
                }
                var n = Ui.Label(row.transform, "Name", p.Name, Theme.Name, L.Body, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
                n.rectTransform.At(80, 0, Inner - 80 - 180, 36, 0, 0.5f);
                var id = p.Id;
                var b = Win.Plate(row.transform, "Unblock", Lang.T("Unblock"), false, () => Unblock(id), L.Min);
                b.GetComponent<RectTransform>().At(-12, 0, 160, 62, 1, 0.5f);
                b.interactable = !busy;
                y -= 98;
            }
            return UError(c, y);
        }
    }
}
