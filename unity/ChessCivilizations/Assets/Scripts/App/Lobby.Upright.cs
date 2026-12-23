// Online lobby (Play a Friend, Ranked Online), upright phone form (unity/PHONE-LAYOUT.md): the connection line on
// top, then one scrolling column; the main action stays in the foot bar.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public partial class LobbyScreen
    {
        const float PW = Boot.PortraitW, Pad = Win.PPad, Inner = PW - 2 * Pad;

        void PaintUpright()
        {
            bool friend = Kind == LobbyKind.Friend;
            var f = Win.Build(root, Lang.T("Online"), Lang.T(friend ? "Private room" : "Ranked pairing"), Lang.T(friend ? "Play a Friend" : "Ranked Online"), Exit);
            var st = net?.Status ?? NetStatus.Unavailable;
            var c = Win.BodyScroll(f, out _, 0, phase.ToString());
            float y = -18;
            string line = !Net.Supported ? Lang.T("Online play is not available in the browser build – play online in the web game.")
                : !Net.Configured ? Lang.T("Online play is unavailable. Check your connection and try again.")
                : $"<b>{Net.StatusText(st)}</b> · {Lang.T(st == NetStatus.Online ? (friend ? "Guests can play or watch. Both players tap “I'm ready”." : "You are paired with a player who chose the same time control.") : st == NetStatus.Unavailable ? (net != null && net.Banned ? "Reports about this player were reviewed and online play was closed. Games against the computer, lessons and puzzles still work. Write to support if you think this is a mistake." : "Online play needs the game server. Retrying automatically.") : "Opening a secure session with the server.")}";
            y = Win.Para(c, "Net", line, Pad, y, Inner, L.Min, st == NetStatus.Online ? Win.GoldHi : Win.Muted) - 10;
            statusLine = null;

            if (!Net.Configured)
            {
                Win.EndScroll(c, y);
                Win.Status(f, Lang.T("Online play is off"), Lang.T("Local games, lessons and the collection work without a server."));
                var acts = new List<(string, bool, UnityEngine.Events.UnityAction)> { (Lang.T("Back"), false, () => app.Show(ScreenId.Menu)) };
                if (Net.Supported) acts.Add((Lang.T("Settings"), true, () => app.Show(ScreenId.Settings)));
                Win.Actions(f, acts.ToArray());
                return;
            }

            bool online = st == NetStatus.Online && !busy;
            switch (phase)
            {
                case Phase.Notice:
                    y = Win.Para(c, "Title", notice ?? "", Pad, y - 40, Inner, 28, Win.Ivory);
                    Win.Status(f, Lang.T(friend ? "Play a Friend" : "Ranked Online"), "");
                    if (noticeAccount)
                        Win.Actions(f, (Lang.T("Back to the lobby"), false, () => { phase = Phase.Choose; noticeAccount = false; Paint(); }),
                            (Lang.T("Sign in"), true, () => { AccountScreen.OpenTab = AccountScreen.Tab.Account; AccountScreen.BackTo = ScreenId.Lobby; app.Show(ScreenId.Account); }));
                    else Win.Actions(f, noticeAgain
                        ? (Lang.T("Search again"), true, (UnityEngine.Events.UnityAction)(() => { phase = Phase.Choose; Search(); }))
                        : (Lang.T("Back to the lobby"), true, () => { phase = Phase.Choose; Paint(); }));
                    break;
                case Phase.Searching:
                    var t = Ui.Label(c, "Title", Lang.T("Searching for an opponent…"), Theme.Display, 30, Win.Ivory, TextAnchor.MiddleCenter);
                    t.rectTransform.At(0, y - 60, Inner, 44, 0.5f, 1);
                    elapsed = Ui.Label(c, "Sub", "", Theme.Name, L.Small, Win.Muted, TextAnchor.MiddleCenter);
                    elapsed.rectTransform.At(0, y - 112, Inner, 34, 0.5f, 1);
                    y -= 160;
                    Win.Status(f, Lang.T("Ranked Online"), Lang.T("Ranked games: the server rates the result (MMR) and civilization cosmetics open with your highest MMR."));
                    Win.Actions(f, (Lang.T("Cancel search"), false, CancelSearch));
                    break;
                case Phase.Room:
                    y = RoomUpright(f, c, y);
                    break;
                default:
                    y = friend ? FriendUpright(f, c, y, online) : QueueUpright(f, c, y, online);
                    break;
            }
            Win.EndScroll(c, y);
            Tick();
        }

        float TcUpright(RectTransform c, string[] tcs, float y)
        {
            float bw = (Inner - (tcs.Length - 1) * 10) / tcs.Length;
            for (int i = 0; i < tcs.Length; i++)
            {
                var id = tcs[i];
                var b = Win.Choice(c, "Tc" + id, id == tc, () => { tc = id; Paint(); });
                b.GetComponent<RectTransform>().At(Pad + i * (bw + 10), y, bw, 100, 0, 1);
                var l = Ui.Label(b.transform, "Label", id, Theme.Display, 30, Win.Ivory, TextAnchor.MiddleCenter);
                l.rectTransform.At(0, 14, bw - 12, 40);
                var s = Ui.Label(b.transform, "Sub", Net.TcName(id), Theme.Name, L.Min, Theme.Hex("#cdb994"), TextAnchor.MiddleCenter);
                s.rectTransform.At(0, -22, bw - 12, 28);
            }
            return y - 116;
        }

        float QueueUpright(Win.Frame f, RectTransform c, float y, bool online)
        {
            if (!System.Array.Exists(OnlineRules.QueueTcs, t => t == tc)) tc = OnlineRules.QueueTcs[0];
            y = Win.PSection(c, Lang.T("Time control"), y);
            y = TcUpright(c, OnlineRules.QueueTcs, y);
            y = Win.Para(c, "Hint", Lang.T("Ranked games: the server rates the result (MMR) and civilization cosmetics open with your highest MMR."), Pad, y, Inner, L.Min, Win.Muted) - 10;
            y = Win.PSection(c, Lang.T("MMR"), y);
            var p = Store.Profile.progress;
            RatingMirror r = Net.Rating?.Mirror() ?? (p.hasRating ? p.rating : null);
            if (r == null || r.games == 0) y = Win.Para(c, "None", Lang.T("No ranked games yet – Find Match starts your first rated game."), Pad, y, Inner, L.Small, Win.Text);
            else
            {
                var mmr = Ui.Label(c, "Mmr", Lang.F("MMR {0}", r.mmr), Theme.Display, 46, Win.GoldHi, TextAnchor.MiddleLeft);
                mmr.rectTransform.At(Pad, y, Inner, 60, 0, 1);
                y = Win.Para(c, "Peak", Lang.F("Peak {0} · {1} ranked games", r.peak, r.games), Pad, y - 66, Inner, L.Small, Win.Text);
                if (r.hasRecord)
                {
                    int n = r.wins + r.losses + r.draws;
                    y = Win.Para(c, "Record", $"{Lang.T("Wins")} {r.wins} · {Lang.T("Losses")} {r.losses} · {Lang.T("Draws")} {r.draws} · {Lang.T("Win Rate")} {(n > 0 ? Mathf.RoundToInt(100f * r.wins / n) : 0)}%", Pad, y, Inner, L.Min, Win.Muted);
                }
                int next = new[] { Balance.CosmeticMmr(CosmeticCategory.Board), Balance.CosmeticMmr(CosmeticCategory.Hall), Balance.CosmeticMmr(CosmeticCategory.Pieces) }.FirstOrDefaultAbove(r.peak);
                y = Win.Para(c, "Next", next > 0 ? Lang.F("{0} MMR to go", next - r.peak) : Lang.T("Every civilization cosmetic is open."), Pad, y, Inner, L.Min, Win.Muted, FontStyle.Italic);
            }
            Win.Status(f, Lang.T("Ranked Online"), Lang.T("You are paired with a player who chose the same time control."));
            var b = Win.Actions(f, (Lang.T("Back"), false, Exit), (Lang.T("Find opponent"), true, Search));
            b[1].interactable = online;
            return y;
        }

        float FriendUpright(Win.Frame f, RectTransform c, float y, bool online)
        {
            y = Win.PSection(c, invited != null ? Lang.F("Invite {0}", invited.Name) : Lang.T("Create room"), y);
            var cap = Ui.Label(c, "TcLabel", Ui.Spaced(Lang.Upper(Lang.T("Time control")), 1), Theme.BodyBold, L.Min, Win.Muted, TextAnchor.MiddleLeft);
            cap.rectTransform.At(Pad, y, Inner, 26, 0, 1);
            y = TcUpright(c, OnlineRules.FriendTcs, y - 32);
            var sc = Ui.Label(c, "ColorLabel", Ui.Spaced(Lang.Upper(Lang.T("Your side")), 1), Theme.BodyBold, L.Min, Win.Muted, TextAnchor.MiddleLeft);
            sc.rectTransform.At(Pad, y, Inner, 26, 0, 1);
            string[] ids = { "random", "w", "b" }, names = { Lang.T("Random"), Lang.T("White"), Lang.T("Black") };
            float third = (Inner - 20) / 3;
            for (int i = 0; i < 3; i++)
            {
                var id = ids[i];
                var b = Win.Plate(c, "Color" + id, names[i], color == id, () => { color = id; Paint(); }, 16);
                b.GetComponent<RectTransform>().At(Pad + i * (third + 10), y - 32, third, 64, 0, 1);
            }
            y -= 110;
            var create = Win.Plate(c, "Create", invited != null ? Lang.F("Invite {0}", invited.Name) : Lang.T("Create room"), true, Create, 18, "crown");
            create.GetComponent<RectTransform>().At(Pad, y, Inner, 72, 0, 1);
            create.interactable = online;
            y -= 96;

            y = Win.PSection(c, Lang.T("Join a room"), y);
            var field = Win.Field(c, "Code", code, "ABCD-2345", 12);
            field.GetComponent<RectTransform>().At(Pad, y, Inner - 170, 72, 0, 1);
            field.onValueChanged.AddListener(v => code = v);
            var join = Win.Plate(c, "Join", Lang.T("Join"), false, Join, L.Min, "next");
            join.GetComponent<RectTransform>().At(-Pad, y, 160, 72, 1, 1);
            join.interactable = online;
            y = Win.Para(c, "JoinHint", Lang.T("Ask your friend for their 8-character code."), Pad, y - 82, Inner, L.Min, Win.Muted) - 10;

            y = Win.PSection(c, Lang.T("Watch a game"), y);
            var wf = Win.Field(c, "WatchCode", watch, "ABCDE-23456", 14);
            wf.GetComponent<RectTransform>().At(Pad, y, Inner - 170, 72, 0, 1);
            wf.onValueChanged.AddListener(v => watch = v);
            var wb = Win.Plate(c, "Watch", Lang.T("Watch"), false, Watch, L.Min, "eye");
            wb.GetComponent<RectTransform>().At(-Pad, y, 160, 72, 1, 1);
            wb.interactable = online;
            y -= 90;

            Win.Status(f, Lang.T("Play a Friend"), Lang.T("Private room · unrated"));
            Win.Actions(f, (Lang.T("Back"), false, Exit));
            return y;
        }

        float RoomUpright(Win.Frame f, RectTransform c, float y)
        {
            Note();
            var v = view;
            bool host = v.Role == "creator";
            var k = Ui.Label(c, "Kicker", Ui.Spaced(Lang.Upper($"{v.TcId} · {Net.TcName(v.TcId)} · {Lang.T(v.Kind == "queue" ? "ranked" : "private room")}"), 1), Theme.BodyBold, L.Min, Win.Gold, TextAnchor.MiddleLeft);
            k.rectTransform.At(Pad, y, Inner, 26, 0, 1);
            y = Win.Para(c, "Heading", v.Status == "open" ? WaitingText : Lang.T(v.Kind == "queue" ? "Opponent found – starting…" : !v.ReadyYou ? "Press Ready to start." : "Waiting for the other player…"), Pad, y - 32, Inner, 28, Win.Ivory) - 6;

            var me = net.Me?.Name ?? Store.Profile.DisplayName;
            var opp = v.OpponentInfo;
            if (v.Kind == "queue" && opp != null)
            {
                // a ranked pairing shows who you meet: portrait, rank, MMR and sportsmanship
                y = SocialUi.Versus(c, Pad, y, v.Mine ?? net.Me, opp) - 12;
            }
            else
            {
                SeatUpright(c, y, me, v.ReadyYou, true, true);
                if (opp != null) SeatUpright(c, y - 96, opp.Name, v.ReadyOpponent, false, opp.Online);
                else SeatUpright(c, y - 96, Lang.T("Free seat"), false, false, false, true);
                y -= 200;
            }

            if (host && v.Status == "open" && !string.IsNullOrEmpty(v.InviteCode))
            {
                var well = Win.Well(c, "Invite");
                well.rectTransform.At(Pad, y, Inner, 250, 0, 1);
                Win.Caption(well.transform, "Kicker", Lang.T("Join code"), 24, -24, 400);
                var code = Ui.Label(well.transform, "Code", OnlineRules.FormatInvite(v.InviteCode), Theme.Display, 56, Win.GoldHi, TextAnchor.MiddleLeft);
                code.rectTransform.At(24, -54, Inner - 48, 76, 0, 1);
                var copy = Win.Plate(well.transform, "Copy", Lang.T("Copy code"), true, () => { GUIUtility.systemCopyBuffer = v.InviteCode; app.Toast(Lang.T("Join code copied.")); }, 17);
                copy.GetComponent<RectTransform>().At(24, -144, 240, 68, 0, 1);
                expires = Ui.Label(well.transform, "Expires", "", Theme.Name, L.Min, Win.Muted, TextAnchor.MiddleLeft);
                expires.rectTransform.At(280, -160, Inner - 300, 36, 0, 1);
                y -= 266;
            }

            Win.Status(f, Lang.T(v.Kind == "queue" ? "Ranked Online" : "Play a Friend"), Lang.T(v.Kind == "queue" ? "You are paired with a player who chose the same time control." : "Share the link or the code. The game starts when both are ready."));
            var acts = new List<(string, bool, UnityEngine.Events.UnityAction)>();
            acts.Add((Lang.T(host ? "Close room" : "Leave room"), false, LeaveRoom));
            if (v.Kind == "invite" && v.Status == "pending" && !v.ReadyYou) acts.Add((Lang.T("I'm ready"), true, Ready));
            var buttons = Win.Actions(f, acts.ToArray());
            foreach (var b in buttons) b.interactable = !busy;
            return y;
        }

        static void SeatUpright(Transform c, float y, string name, bool ready, bool you, bool online, bool empty = false)
        {
            var row = Ui.Panel(c, "Seat" + name, Theme.Hex("#1c1511", 0.85f));
            row.rectTransform.At(Pad, y, Inner, 84, 0, 1);
            var dot = Ui.Image(row.transform, "Dot", online ? Theme.Hex("#7fc47a") : Theme.Hex("#6d6259"), Theme.Circle);
            dot.rectTransform.At(22, 0, 16, 16, 0, 0.5f);
            var n = Ui.Label(row.transform, "Name", empty ? $"<i>{name}</i>" : $"<b>{name}</b>{(you ? $"  <size=17><color=#a3927b>{Lang.T("you")}</color></size>" : "")}", Theme.Name, L.Body, empty ? Win.Muted : Win.Ivory, TextAnchor.MiddleLeft);
            n.rectTransform.At(52, 0, Inner - 52 - 170, 40, 0, 0.5f);
            if (empty) return;
            var r = Ui.Label(row.transform, "Ready", ready ? "✓ " + Lang.T("Ready") : Lang.T("Not ready"), Theme.BodyBold, L.Min, ready ? Win.GoldHi : Win.Muted, TextAnchor.MiddleRight);
            r.rectTransform.At(-20, 0, 160, 30, 1, 0.5f);
        }
    }
}
