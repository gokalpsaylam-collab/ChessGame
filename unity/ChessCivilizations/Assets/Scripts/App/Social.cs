// Friends and sportsmanship (Core/Social.cs): what the device knows, and the pieces the screens share – stars, the
// laurel around a portrait, the rating row of the result window, a player's card, the pairing's two players.
using System.Collections.Generic;
using System.Linq;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public static class Social
    {
        /// <summary>The player as others see them (null before the server told).</summary>
        public static PlayerInfo Me;
        /// <summary>The code friends add this player with.</summary>
        public static string Code = "";
        public static readonly List<SocialPlayer> Friends = new List<SocialPlayer>(), Requests = new List<SocialPlayer>(), Top = new List<SocialPlayer>();
        public static int OnlineCount => Friends.Count(f => f.State != FriendState.Offline);
        public static SocialPlayer Friend(string id) => Friends.FirstOrDefault(f => f.Info.Id == id);
    }

    public static class SocialUi
    {
        static readonly Color[] LaurelInk = { Theme.Hex("#ffcf4d"), Theme.Hex("#eef4ff"), Theme.Hex("#d9803c") };
        static readonly Color StarOn = Theme.Hex("#f5c95f"), StarOff = Theme.Hex("#4a3d31");
        public static readonly Color Green = Theme.Hex("#7fc47a"), Amber = Theme.Hex("#e8b04a"), Grey = Theme.Hex("#6d6259");

        /// <summary>The wreath of the ten best-rated opponents around a portrait – gold for the first, silver for the second
        /// and third, bronze to the tenth – with a star on its upper edge. Nothing for everyone else.</summary>
        public static void Laurel(RectTransform portrait, Sportsmanship fair)
        {
            if (fair == null || fair.Laurel == 0) return;
            float s = portrait.sizeDelta.x;
            var ink = LaurelInk[fair.Laurel - 1];
            var glow = Ui.Image(portrait, "LaurelGlow", new Color(ink.r, ink.g, ink.b, 0.55f), Theme.Art("Ui/soft-light"));
            glow.rectTransform.At(0, 0, s * 1.55f, s * 1.55f);
            glow.transform.SetAsFirstSibling();
            var w = Ui.Picture(portrait, "Laurel", Theme.Art("Ui/laurel-silver"));
            w.color = ink;
            w.rectTransform.At(0, 0, s * 1.24f, s * 1.24f);
            float m = s * 0.3f;
            var seal = Ui.Image(portrait, "LaurelStar", ink, Theme.Circle);
            seal.rectTransform.At(0, s * 0.53f, m, m);
            var core = Ui.Image(seal.transform, "Core", Theme.Hex("#2a1a10"), Theme.Circle);
            core.rectTransform.Fill(1.5f, 1.5f, 1.5f, 1.5f);
            var star = Ui.Picture(core.transform, "Star", Theme.Icon("star"));
            star.color = ink; star.rectTransform.Fill(m * 0.17f, m * 0.17f, m * 0.17f, m * 0.17f);
        }

        /// <summary>Five stars with the score filled in (tenths too).</summary>
        public static void Stars(Transform parent, float x, float y, float size, double score, float ax = 0, float ay = 0.5f)
        {
            float gap = size * 0.16f;
            var row = Ui.Rect("Stars", parent);
            row.At(x, y, 5 * size + 4 * gap, size, ax, ay);
            for (int i = 0; i < 5; i++)
            {
                float fill = Mathf.Clamp01((float)score - i);
                var back = Ui.Picture(row, "Off" + i, Theme.Icon("star"));
                back.color = StarOff; back.rectTransform.At(i * (size + gap), 0, size, size, 0, 0.5f);
                if (fill <= 0) continue;
                var clip = Ui.Rect("Clip" + i, row);
                clip.At(i * (size + gap), 0, size * fill, size, 0, 0.5f);
                clip.gameObject.AddComponent<RectMask2D>();
                var on = Ui.Picture(clip, "On", Theme.Icon("star"));
                on.color = StarOn; on.rectTransform.At(0, 0, size, size, 0, 0.5f);
            }
        }

        public static string FairText(Sportsmanship f) => f == null || !f.Shown ? Lang.T("Not rated yet")
            : f.Score.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + "  ·  " + Lang.F("{0} ratings", f.Votes);

        /// <summary>A small green count at a plate's right edge (friends here now); a gold rim when a request waits.</summary>
        public static void CountDot(Transform plate, int n, bool request)
        {
            if (n == 0 && !request) return;
            var d = Ui.Image(plate, "Count", request ? Win.GoldHi : Theme.Hex("#1d3a1b"), Theme.Circle);
            d.rectTransform.At(-12, -10, 28, 28, 1, 1);
            var c = Ui.Image(d.transform, "Core", Theme.Hex("#2f6b2b"), Theme.Circle);
            c.rectTransform.Fill(2, 2, 2, 2);
            var t = Ui.Label(d.transform, "N", n.ToString(), Theme.BodyBold, 16, Color.white, TextAnchor.MiddleCenter);
            t.rectTransform.Fill();
        }

        public static Sprite Face(PlayerInfo p)
        {
            int dash = p.Avatar?.LastIndexOf('-') ?? -1;
            return dash > 0 && int.TryParse(p.Avatar.Substring(dash + 1), out int n) ? Theme.Avatar(p.CivEnum, n) : Theme.Emblem(p.CivEnum);
        }

        public static RectTransform Portrait(Transform parent, PlayerInfo p, float size)
        {
            var r = PlayerFrame.Round(parent, "Portrait", Face(p), size, PlayerFrame.GoldHi, PlayerFrame.GoldLo, Theme.Hex(Catalog.Get(p.CivEnum).Primary));
            Laurel(r, p.Fair);
            return r;
        }

        // ───────── after a game ─────────
        /// <summary>The rating row of the result window: how was it to play with them, five stars to tap, Add friend.</summary>
        public static float RateOpponent(RectTransform d, Boot app, PlayerInfo opp, string matchId, float y)
        {
            bool friend = Social.Friend(opp.Id) != null;
            float w = PDialog.Inner, h = friend ? 128 : 206;
            var well = Win.Well(d, "Rate");
            well.rectTransform.At(0, y, w, h, 0.5f, 1);
            var q = Ui.Label(well.transform, "Question", Lang.F("How was it to play with {0}?", opp.Name), Theme.Name, L.Small, Win.Ivory, TextAnchor.MiddleCenter);
            q.rectTransform.At(0, -10, w - 24, 32, 0.5f, 1);
            var words = Ui.Label(well.transform, "Word", Lang.T("Tap a star – only the average is shown to others"), Theme.Name, 16, Win.Muted, TextAnchor.MiddleCenter, FontStyle.Italic);
            words.rectTransform.At(0, -100, w - 24, 24, 0.5f, 1);
            var stars = new Image[5];
            for (int i = 0; i < 5; i++)
            {
                int n = i + 1;
                var hit = Ui.Image(well.transform, "Star" + n, new Color(0, 0, 0, 0.001f), null, true);
                hit.rectTransform.At((i - 2) * 72, -40, 72, 62, 0.5f, 1);
                stars[i] = Ui.Picture(hit.transform, "Pic", Theme.Icon("star"));
                stars[i].color = StarOff;
                stars[i].rectTransform.At(0, 0, 46, 46);
                var b = hit.gameObject.AddComponent<Button>();
                b.targetGraphic = stars[i];
                b.onClick.AddListener(() =>
                {
                    Sfx.Play(SoundName.Select);
                    for (int k = 0; k < 5; k++) stars[k].color = k < n ? StarOn : StarOff;
                    words.text = Lang.T(new[] { "Unpleasant", "Not great", "Fine", "Enjoyable", "A great opponent" }[n - 1]) + "  ·  " + Lang.T("Thank you!");
                    words.color = Win.GoldHi;
                });
            }
            if (!friend) Win.Plate(well.transform, "AddFriend", Lang.T("Add as friend"), false, () => app.Toast(Lang.F("Friend request sent to {0}.", opp.Name)), L.Min, "users")
                .GetComponent<RectTransform>().At(0, -130, w - 40, 64, 0.5f, 1);
            return y - h - 8;
        }

        // ───────── a player's card ─────────
        public static void OpenCard(Boot app, PlayerInfo p, string matchId = null)
        {
            var d = PDialog.Open(app);
            float y = -56;
            Portrait(d, p, 190).At(0, y, 190, 190, 0.5f, 1);
            y -= 212;
            y = PDialog.Title(d, Lang.Upper(p.Name), y, 40, Win.GoldHi);
            var title = Catalog.Title(p.Title);
            y = PDialog.Text(d, "Civ", $"{Lang.T(Catalog.Get(p.CivEnum).Name)} · {Lang.T(title.Name)}" + (p.Mmr > 0 ? $" · {p.Mmr} MMR" : ""), y + 4, L.Small, Theme.Hex("#cdb48c"));
            var well = Win.Well(d, "Fair");
            float h = p.Fair.Laurel > 0 ? 158 : 118;
            well.rectTransform.At(0, y, PDialog.Inner, h, 0.5f, 1);
            var k = Ui.Label(well.transform, "Kicker", Ui.Spaced(Lang.Upper(Lang.T("Sportsmanship")), 1), Theme.BodyBold, L.Min, Win.Gold, TextAnchor.MiddleCenter);
            k.rectTransform.At(0, -10, 400, 26, 0.5f, 1);
            Stars(well.transform, 0, -40, 34, p.Fair.Shown ? p.Fair.Score : 0, 0.5f, 1);
            var t = Ui.Label(well.transform, "Text", FairText(p.Fair), Theme.Name, L.Small, Win.Ivory, TextAnchor.MiddleCenter);
            t.rectTransform.At(0, -80, 400, 28, 0.5f, 1);
            if (p.Fair.Laurel > 0)
            {
                var pl = Ui.Label(well.transform, "Place", Lang.F("Number {0} on the sportsmanship board", p.Fair.Place), Theme.Name, L.Min, LaurelInk[p.Fair.Laurel - 1], TextAnchor.MiddleCenter, FontStyle.Bold);
                pl.rectTransform.At(0, -114, 460, 28, 0.5f, 1);
            }
            y -= h + 14;
            bool friend = Social.Friend(p.Id) != null;
            y = PDialog.Row(d, y, (Lang.T(friend ? "Friends" : "Add as friend"), !friend, () => { app.CloseModal(); if (!friend) app.Toast(Lang.F("Friend request sent to {0}.", p.Name)); }), (Lang.T("Close"), false, app.CloseModal));
            PDialog.Finish(d, y);
        }

        // ───────── the pairing ─────────
        /// <summary>The two players of a ranked pairing, one above the other with crossed swords between them.</summary>
        public static float Versus(Transform c, float y, PlayerInfo me, PlayerInfo opp)
        {
            y = Side(c, y, me, true);
            var ic = Ui.Picture(c, "Swords", Theme.Icon("swords"));
            ic.color = Win.GoldHi; ic.rectTransform.At(0, y - 8, 44, 44, 0.5f, 1);
            return Side(c, y - 60, opp, false);
        }

        static float Side(Transform c, float y, PlayerInfo p, bool you)
        {
            const float H = 176, W = Boot.PortraitW - 2 * Win.PPad;
            var box = Ui.Rect("Side" + p.Name, c).At(Win.PPad, y, W, H, 0, 1);
            PlayerFrame.Plate(box, Theme.Hex(Catalog.Get(p.CivEnum).Primary));
            Portrait(box, p, 126).At(26, 0, 126, 126, 0, 0.5f);
            const float tx = 178;
            var n = Ui.Label(box, "Name", $"{p.Name}{(you ? $"  <size=17><color=#a3927b>{Lang.T("you")}</color></size>" : "")}", Theme.Display, 30, Win.Ivory, TextAnchor.MiddleLeft);
            n.rectTransform.At(tx, 52, W - tx - 12, 40, 0, 0.5f);
            var title = Catalog.Title(p.Title);
            var ins = Ui.Picture(box, "Insignia", Theme.Art("Ranks/" + title.Id));
            ins.rectTransform.At(tx - 2, 14, 30, 30, 0, 0.5f);
            var r = Ui.Label(box, "Rank", $"{Lang.T(title.Name)}  ·  <b>{p.Mmr} MMR</b>", Theme.Name, L.Small, Win.GoldHi, TextAnchor.MiddleLeft);
            r.rectTransform.At(tx + 36, 14, W - tx - 48, 30, 0, 0.5f);
            Stars(box, tx, -22, 24, p.Fair.Shown ? p.Fair.Score : 0);
            var ft = Ui.Label(box, "Fair", FairText(p.Fair), Theme.Name, 17, Win.Text, TextAnchor.MiddleLeft);
            ft.rectTransform.At(tx + 148, -22, W - tx - 152, 28, 0, 0.5f);
            if (p.Fair.Laurel > 0)
            {
                var pl = Ui.Label(box, "Place", Lang.F("Sportsmanship board: number {0}", p.Fair.Place), Theme.Name, 17, LaurelInk[p.Fair.Laurel - 1], TextAnchor.MiddleLeft, FontStyle.Bold);
                pl.rectTransform.At(tx, -54, W - tx - 12, 26, 0, 0.5f);
            }
            return y - H;
        }
    }

    /// <summary>Friends: who is here, who is playing (and may be watched), requests; the sportsmanship board.</summary>
    public class FriendsScreen : ScreenBase
    {
        public static bool OpenBoard;
        const float W = Boot.PortraitW, Pad = Win.PPad, Inner = W - 2 * Pad;
        bool board;
        public override bool SupportsCompact => true;
        public override void Build() { board = OpenBoard; OpenBoard = false; Paint(); }
        public override bool OnEscape() { app.Show(ScreenId.Menu); return true; }

        void Paint()
        {
            Ui.Clear(root);
            var f = Win.Build(root, Lang.T("Friends"), Lang.T("Players"), Lang.T(board ? "Sportsmanship" : "Friends"), () => app.Show(ScreenId.Menu), 1240);
            var c = Win.BodyScroll(f, out _);
            float y = -18, half = (Inner - 10) / 2;
            Win.Plate(c, "TabFriends", Lang.T("Friends"), !board, () => { board = false; Paint(); }, 16).GetComponent<RectTransform>().At(Pad, y, half, 64, 0, 1);
            Win.Plate(c, "TabBoard", Lang.T("Ranking"), board, () => { board = true; Paint(); }, 16).GetComponent<RectTransform>().At(Pad + half + 10, y, half, 64, 0, 1);
            y -= 84;
            y = board ? Board(c, y) : List(c, y);
            Win.EndScroll(c, y);
            if (board) Win.Status(f, Lang.T("Players who are good to play with"), Lang.T("Opponents give the stars after their games."));
            else Win.Status(f, Lang.F("{0} of {1} friends are here", Social.OnlineCount, Social.Friends.Count), Lang.T("You can hide your own status in the settings."));
            Win.Actions(f, (Lang.T("Back"), false, () => app.Show(ScreenId.Menu)), (Lang.T("Add friend"), true, AddFriend));
        }

        void AddFriend()
        {
            var d = PDialog.Open(app);
            float y = PDialog.Kicker(d, Lang.T("Add friend"), -28);
            y = PDialog.Text(d, "Hint", Lang.T("Enter your friend's code, or give them yours."), y, L.Small, Win.Ivory);
            var field = Win.Field(d, "Code", "", "ABCD-2345", 12);
            field.GetComponent<RectTransform>().At(0, y, PDialog.Inner, 72, 0.5f, 1);
            y -= 90;
            y = PDialog.Text(d, "Mine", Lang.F("Your code: {0}", $"<b><color=#e6c98d>{Social.Code}</color></b>"), y, L.Body, Win.Text);
            y = PDialog.Row(d, y - 6, (Lang.T("Copy my code"), false, () => { GUIUtility.systemCopyBuffer = Social.Code; app.Toast(Lang.T("Friend code copied.")); }), (Lang.T("Send request"), true, app.CloseModal));
            PDialog.Finish(d, y);
        }

        float List(RectTransform c, float y)
        {
            if (Social.Requests.Count > 0)
            {
                y = Win.PSection(c, Lang.T("Friend requests"), y);
                foreach (var r in Social.Requests)
                {
                    var box = Row(c, y, r.Info, Lang.F("Wants to be your friend"), Win.GoldHi, null, 118);
                    var no = Win.Plate(box, "No", "✕", false, () => { }, 20);
                    no.GetComponent<RectTransform>().At(-12, 0, 60, 62, 1, 0.5f);
                    var yes = Win.Plate(box, "Yes", Lang.T("Accept"), true, () => { }, 15);
                    yes.GetComponent<RectTransform>().At(-80, 0, 116, 62, 1, 0.5f);
                    y -= 128;
                }
                y -= 8;
            }
            y = Win.PSection(c, Lang.T("Friends"), y, Lang.F("Your code: {0}", Social.Code));
            foreach (var p in Social.Friends.OrderByDescending(p => p.State).ThenBy(p => p.LastSeenMinutes))
            {
                string line = p.State == FriendState.Playing ? $"{Lang.T("In a game")} · {Lang.T(p.GameKind == "ranked" ? "ranked" : "private room")} {p.GameTc}"
                    : p.State == FriendState.Online ? Lang.T("Online") : Ago(p.LastSeenMinutes);
                var ink = p.State == FriendState.Playing ? SocialUi.Amber : p.State == FriendState.Online ? SocialUi.Green : Win.Muted;
                var dot = p.State == FriendState.Playing ? SocialUi.Amber : p.State == FriendState.Online ? SocialUi.Green : SocialUi.Grey;
                var box = Row(c, y, p.Info, line, ink, dot, 118);
                if (p.State == FriendState.Playing && p.CanWatch) Side(box, "Watch", "Watch", "eye", true);
                else if (p.State == FriendState.Online) Side(box, "Invite", "Invite", "swords", false);
                y -= 128;
            }
            return y;
        }

        void Side(RectTransform box, string name, string label, string icon, bool gold)
            => Win.Plate(box, name, Lang.T(label), gold, () => { }, 15, icon).GetComponent<RectTransform>().At(-12, 0, 150, 64, 1, 0.5f);

        static string Ago(int min) => min < 60 ? Lang.F("{0} minutes ago", min) : min < 1440 ? Lang.F("{0} hours ago", min / 60) : Lang.F("{0} days ago", min / 1440);

        RectTransform Row(RectTransform c, float y, PlayerInfo p, string line, Color ink, Color? dot, float h)
        {
            var row = Ui.Panel(c, "Row" + p.Name, Theme.Hex("#1c1511", 0.85f), true).rectTransform;
            row.At(Pad, y, Inner, h, 0, 1);
            var b = row.gameObject.AddComponent<Button>();
            b.targetGraphic = row.GetComponent<Image>();
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); SocialUi.OpenCard(app, p); });
            var face = SocialUi.Portrait(row, p, 80);
            face.At(20, 0, 80, 80, 0, 0.5f);
            if (dot != null)
            {
                var edge = Ui.Image(face, "Dot", Theme.Hex("#17110e"), Theme.Circle);
                edge.rectTransform.At(0, 2, 24, 24, 1, 0);
                Ui.Image(edge.transform, "In", dot.Value, Theme.Circle).rectTransform.Fill(3, 3, 3, 3);
            }
            var n = Ui.Label(row, "Name", p.Name, Theme.Name, L.Body, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
            n.rectTransform.At(120, 30, 270, 32, 0, 0.5f);
            var s = Ui.Label(row, "State", line, Theme.Name, 17, ink, TextAnchor.MiddleLeft);
            s.rectTransform.At(120, 0, 270, 26, 0, 0.5f);
            SocialUi.Stars(row, 120, -30, 17, p.Fair.Shown ? p.Fair.Score : 0);
            var t = Ui.Label(row, "Score", p.Fair.Shown ? p.Fair.Score.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) : Lang.T("Not rated yet"), Theme.Name, 16, Win.Text, TextAnchor.MiddleLeft);
            t.rectTransform.At(226, -30, 160, 24, 0, 0.5f);
            return row;
        }

        float Board(RectTransform c, float y)
        {
            y = Win.PSection(c, Lang.T("Sportsmanship board"), y, Lang.T("Average of 5 stars"));
            foreach (var p in Social.Top)
            {
                bool lit = p.You;
                var row = Ui.Panel(c, "Top" + p.Info.Fair.Place, lit ? Theme.Hex("#4a3517", 0.95f) : Theme.Hex("#1c1511", 0.85f), true).rectTransform;
                row.At(Pad, y, Inner, 104, 0, 1);
                var info = p.Info;
                var b = row.gameObject.AddComponent<Button>();
                b.targetGraphic = row.GetComponent<Image>();
                b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); SocialUi.OpenCard(app, info); });
                var no = Ui.Label(row, "Place", info.Fair.Place.ToString(), Theme.Display, 30, Win.GoldHi, TextAnchor.MiddleCenter);
                no.rectTransform.At(8, 0, 46, 44, 0, 0.5f);
                SocialUi.Portrait(row, info, 72).At(68, 0, 72, 72, 0, 0.5f);
                var n = Ui.Label(row, "Name", info.Name + (lit ? $"  <size=16><color=#cdb48c>{Lang.T("you")}</color></size>" : ""), Theme.Name, L.Body, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
                n.rectTransform.At(162, 16, 230, 32, 0, 0.5f);
                var m = Ui.Label(row, "Votes", $"{Lang.T(Catalog.Get(info.CivEnum).Name)} · {Lang.F("{0} ratings", info.Fair.Votes)}", Theme.Name, 17, Win.Muted, TextAnchor.MiddleLeft);
                m.rectTransform.At(162, -18, 230, 26, 0, 0.5f);
                var s = Ui.Label(row, "Score", info.Fair.Score.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture), Theme.Display, 30, Win.GoldHi, TextAnchor.MiddleRight);
                s.rectTransform.At(-20, 16, 120, 36, 1, 0.5f);
                SocialUi.Stars(row, -20, -20, 18, info.Fair.Score, 1);
                y -= 112;
            }
            return y;
        }
    }
}
