// Account window, upright phone form (unity/PHONE-LAYOUT.md): the three tabs as plates under the head, then one
// scrolling column for each tab and step. The buttons, requests and texts are the landscape form's (AccountScreen.cs).
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class AccountScreen
    {
        const float PW = Boot.PortraitW, Pad = Win.PPad, Inner = PW - 2 * Pad;

        void PaintUpright()
        {
            var f = Win.Build(root, Lang.T("Account"), Lang.T("Online identity"), Lang.T("Account"), () => app.Show(ScreenId.Menu));
            var acc = net?.Account;
            if (acc != null) Win.Status(f, Lang.T("Signed in"), Store.Profile.DisplayName);
            else Win.Status(f, Lang.T("Playing as a guest"), Lang.T("Sign in with Google or Apple to keep your progress and rating on every device"));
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
                    tab = (Tab)k; error = null;
                    Paint();
                    Load();
                }, 16);
                b.GetComponent<RectTransform>().At(Pad + i * (tw + 10), -14, tw, 64, 0, 1);
            }
            const float top = 90;
            bodyH = Win.BodyHeight(f) - top;
            var c = Win.BodyScroll(f, out _, top, tab + "/" + gamesAt);
            float y = -12;
            if (!Net.Configured)
                y = UCentre(c, y, Lang.T("Online play is off"), Lang.T("Online play is unavailable. Check your connection and try again."));
            else if (tab == Tab.Account) y = UAccount(c, y, acc);
            else if (tab == Tab.Games) y = UGames(c, y);
            else y = UBlocked(c, y);
            Win.EndScroll(c, y);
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
            if (acc == null)
            {
                y = Win.PSection(c, Lang.T("Sign in"), y);
                y = Win.Para(c, "Lead", Lang.T(SsoLead), Pad, y, Inner, L.Small, Win.Text) - 8;
                if (flow.Pending)
                {
                    flow.WaitBox(c, Pad, y, Inner, 220, L.Small, Paint);
                    y -= 236;
                }
                else
                {
                    if (NameNoteText is string note) { GoldNote(c, "NameNote", note, Pad, y, Inner, 112, L.Small); y -= 124; }
                    foreach (var p in SignInAvailability.Methods) { flow.Plate(c, p, Pad, y, Inner, L.Touch + 8, L.Body, !busy, SignIn); y -= L.Touch + 22; }
                    var status = flow.Status();
                    if (status != null)
                    {
                        y = Win.Para(c, "Availability", status, Pad, y, Inner, L.Small, flow.Providers == null ? Win.Muted : Theme.Danger) - 8;
                        if (flow.Providers != null) { UPlate(c, "Retry", Lang.T("Try again"), false, LoadProviders, y); y -= L.Touch + 10; }
                    }
                }
                y = UError(c, y);
                y = Win.Para(c, "Consent", Lang.T(Consent), Pad, y - 4, Inner, L.Min, Win.Muted, FontStyle.Italic);
                y = Win.Para(c, "Note", Lang.T(SsoNote), Pad, y, Inner, L.Min, Win.Muted, FontStyle.Italic) - 20;

                y = Win.PSection(c, Lang.T("Game access"), y);
                for (int i = 0; i < AccessNotes.Length; i++) y = Win.Para(c, "Access" + i, "✓  " + Lang.T(AccessNotes[i]), Pad, y, Inner, L.Small, Win.Text);
                y -= 8;
                UPlate(c, "Export", Lang.T("Download my data"), false, Export, y); y -= L.Touch + 10;
                UPlate(c, "DelGuest", Lang.T("Delete my guest record on the server"), false, () =>
                    app.Confirm(Lang.T("Delete your guest record (name, games, rating) from the server? An unused civilization change is lost. This device starts as a new guest."), Lang.T("Delete"), DeleteGuest), y, size: 15);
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
            foreach (var p in SignInAvailability.Methods) y = UMethod(c, y, p, acc);
            y = UFact(c, y, Lang.T("Member since"), SinceText(acc));
            if (flow.Pending) { flow.WaitBox(c, Pad, y, Inner, 220, L.Small, Paint); y -= 232; }
            else if (acc.NameOpen) { GoldNote(c, "NameGiven", Lang.F(CloudSync.NameGiven, Store.Profile.DisplayName), Pad, y, Inner, 112, L.Small); y -= 124; }
            else if (acc.Methods.Count < 2) { ConnectNote(c, acc, Pad, y, Inner, 112, L.Small); y -= 124; }
            y = Win.Para(c, "Own", Lang.T("Your progress is saved to your account and comes with you to every device.") + " " + Lang.T("Your password and sign-in security are managed by your Google or Apple account."), Pad, y - 4, Inner, L.Min, Win.Muted, FontStyle.Italic);
            y = UError(c, y) - 10;

            y = Win.PSection(c, Lang.T("Devices and data"), y);
            UPlate(c, "Logout", Lang.T("Sign out on this device"), false, () => app.Confirm(Lang.T(LogoutQuestion), Lang.T("Sign out"), () => Logout(false)), y); y -= L.Touch + 10;
            UPlate(c, "LogoutAll", Lang.T("Sign out everywhere"), false, () => app.Confirm(Lang.T("Sign out on every device, this one included?"), Lang.T("Sign out"), () => Logout(true)), y); y -= L.Touch + 10;
            UPlate(c, "Export", Lang.T("Download my data"), false, Export, y); y -= L.Touch + 26;
            UPlate(c, "Delete", Lang.T("Delete account"), false, AskDelete, y, size: 15);
            return y - L.Touch - 10;
        }

        float UMethod(Transform c, float y, string provider, AccountInfo acc)
        {
            bool on = acc.Methods.TryGetValue(provider, out var email), plain = on && email != null;
            var row = Ui.Image(c, "Method-" + provider, Theme.Hex("#0a0705", 0.35f), Theme.Rounded);
            row.rectTransform.At(Pad, y, Inner, 104, 0, 1);
            Mark(row.transform, Theme.Art("Ui/brand-" + provider), 18, -12, 36, 1);
            Ui.Label(row.transform, "L", SignInFlow.NameOf(provider), Theme.Name, L.Body, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold).rectTransform.At(66, -14, 200, 32, 0, 1);
            var v = Ui.Label(row.transform, "V", on ? email ?? Lang.T("Connected") : Lang.T("Not connected"), Theme.Name, L.Body, plain ? Win.Ivory : Win.Muted, TextAnchor.MiddleLeft, plain ? FontStyle.Bold : FontStyle.Italic);
            v.rectTransform.At(18, -58, Inner - 36 - (on ? 0 : 190), 34, 0, 1);
            if (!on) ConnectPlate(row.transform, provider, 178, L.Touch, 18);
            if (!on || !AccountInfo.Relayed(email)) return y - 114;
            Win.Para(row.transform, "Note", Lang.T(RelayNote), 18, -94, Inner - 36, L.Min, Win.Sand);
            float h = 94 + row.transform.Find("Note").GetComponent<Text>().preferredHeight + 14;
            row.rectTransform.At(Pad, y, Inner, h, 0, 1);
            return y - h - 10;
        }

        float UFact(Transform c, float y, string label, string val)
        {
            var row = Ui.Image(c, "Fact" + label, Theme.Hex("#0a0705", 0.35f), Theme.Rounded);
            row.rectTransform.At(Pad, y, Inner, 92, 0, 1);
            var l = Ui.Label(row.transform, "L", Ui.Spaced(Lang.Upper(label), 1), Theme.BodyBold, L.Min, Win.Muted, TextAnchor.MiddleLeft);
            l.rectTransform.At(18, -10, Inner - 36, 28, 0, 1);
            Ui.Label(row.transform, "V", val, Theme.Name, L.Body, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold).rectTransform.At(18, -44, Inner - 36, 34, 0, 1);
            return y - 102;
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

        float bodyH;   // the scrolled area's visible height

        float UReplay(RectTransform c, float y)
        {
            var head = Ui.Label(c, "Head", (game.OpponentDeleted ? Lang.T("Deleted player") : game.Opponent.Name) + "  ·  " + ResultWord(game), Theme.Name, 28, Win.Ivory, TextAnchor.MiddleCenter, FontStyle.Bold);
            head.rectTransform.At(Pad, y, Inner, 40, 0, 1);
            var meta = Ui.Label(c, "Meta", Meta(game), Theme.BodyBold, L.Min - 2, Win.Muted, TextAnchor.MiddleCenter);
            meta.rectTransform.At(Pad, y - 40, Inner, 28, 0, 1);
            y -= 74;

            // the board leaves room for its step row above the foot, so both are seen at once
            float side = Mathf.Clamp(bodyH + y - 10 - L.Touch - 12, 360, Inner);
            var holder = Ui.Rect("BoardHolder", c).At(0, y, side, side, 0.5f, 1);
            var look = Store.Profile.look;
            view = BoardView.Create(holder, side, look.board, Looks.PieceSet(look), game.You == "b" ? Side.Black : Side.White);
            view.SetInteractive(false);
            y -= side + 10;

            // five equal places: first, back, the move, on, last
            const float gap = 10;
            float bw = (Inner - 4 * gap) / 5;
            UPlate(c, "First", "«", false, () => Show(0), y, Pad, bw, 26);
            UPlate(c, "Prev", "‹", false, () => Show(ply - 1), y, Pad + bw + gap, bw, 26);
            plyLabel = Ui.Label(c, "Ply", "", Theme.BodyBold, L.Small, Win.GoldHi, TextAnchor.MiddleCenter);
            var plyWell = Win.Well(c, "PlyWell");
            plyWell.rectTransform.At(Pad + 2 * (bw + gap), y - 5, bw, L.Touch - 10, 0, 1);
            plyLabel.transform.SetAsLastSibling();
            plyLabel.rectTransform.At(Pad + 2 * (bw + gap), y, bw, L.Touch, 0, 1);
            UPlate(c, "Next", "›", false, () => Show(ply + 1), y, Pad + Inner - 2 * bw - gap, bw, 26);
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
            UPlate(c, "List", Lang.T("All games"), false, () => { gamesAt = GamesAt.List; error = null; Paint(); if (!gamesLoaded) Load(); }, y, Pad + half + 10, half);
            y -= L.Touch + 10;
            if (!game.OpponentDeleted)
            {
                UPlate(c, "Block", Lang.T("Block"), false, () => app.Confirm(Lang.F("Block {0}? You will not meet in the queue, their invites and watch codes will not work for you, and their quick phrases will not reach you.", game.Opponent.Name), Lang.T("Block"), Block), y, Pad, half);
                UPlate(c, "Report", Lang.T("Report"), false, () => { gamesAt = GamesAt.Report; error = null; Paint(); }, y, Pad + half + 10, half);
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
            UPlate(c, "Cancel", Lang.T("Cancel"), false, () => { gamesAt = GamesAt.Game; error = null; Paint(); }, y - 8, Pad, half);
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
