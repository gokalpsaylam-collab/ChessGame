// Friends and sportsmanship (Core/Social.cs): what the device knows, and the pieces the screens share – stars, the
// rosette before a name, the rating row of the result window, a player's card, the pairing's two players.
using System.Collections.Generic;
using System.Linq;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    /// <summary>The player's friends and requests as the server last told them, kept fresh while the menu or the friends
    /// screen is open; a friend's call to a room.</summary>
    public static class Social
    {
        public enum Load { Loading, Ready, Guest, Offline }
        public static Load State = Load.Loading;
        /// <summary>The player as others see them (null before the server told).</summary>
        public static PlayerInfo Me => Net.Configured ? Net.Client.Card : null;
        /// <summary>The code friends add this player with.</summary>
        public static string Code = "";
        /// <summary>Friends see this player as offline.</summary>
        public static bool Hidden;
        /// <summary>Friends see this player online, but cannot invite them.</summary>
        public static bool Busy;
        /// <summary>The own status as friends see it: Online, Busy or Offline.</summary>
        public static FriendState Status => Hidden ? FriendState.Offline : Busy ? FriendState.Busy : FriendState.Online;
        /// <summary>The friend list is on the screen (its own screen, or the sheet over the phone menu).</summary>
        public static bool ListShown;
        public static readonly List<SocialPlayer> Friends = new List<SocialPlayer>(), Requests = new List<SocialPlayer>(), Sent = new List<SocialPlayer>(), Top = new List<SocialPlayer>();
        public static Sportsmanship MyFair;
        public static bool HasTop;
        /// <summary>Asked in this run: the button stays on "Request sent" also before the list tells it.</summary>
        public static readonly HashSet<string> Asked = new HashSet<string>();
        /// <summary>The stars given in this run, by match.</summary>
        public static readonly Dictionary<string, int> Given = new Dictionary<string, int>();
        public static event System.Action Changed;

        public static bool SignedIn => Net.Configured && Net.Client.Account != null;
        public static int OnlineCount => Friends.Count(f => f.State != FriendState.Offline);
        public static SocialPlayer Friend(string id) => Friends.FirstOrDefault(f => f.Info.Id == id);
        public static bool Requested(string id) => Requests.Any(f => f.Info.Id == id);
        public static bool HasAsked(string id) => Asked.Contains(id) || Sent.Any(f => f.Info.Id == id);

        const float MenuEvery = 60, ScreenEvery = 20, InviteLives = 60;
        static float last = -1000;
        static bool busy, again;
        static NetClient client;
        static Boot App => Object.FindFirstObjectByType<Boot>();

        /// <summary>Hooks to the client (Net.Client calls this once).</summary>
        public static void Start(NetClient c)
        {
            client = c;
            c.FriendsChanged += Refresh;
            c.FriendInvite += (id, tc, from) => { invite = (id, tc, from); inviteAt = Time.unscaledTime; };
            c.Welcome += (_, __, ___, ____) => Refresh();
            c.AccountChanged += (_, __) =>
            {
                Friends.Clear(); Requests.Clear(); Sent.Clear(); Asked.Clear(); Given.Clear();
                Code = ""; Hidden = Busy = false; State = Load.Loading; last = -1000;
                Refresh();
            };
        }

        public static async void Refresh()
        {
            last = Time.unscaledTime;
            if (!SignedIn) { State = Net.Configured && client != null && client.Status != NetStatus.Unavailable ? Load.Guest : Load.Offline; Changed?.Invoke(); return; }
            if (busy) { again = true; return; }
            busy = true;
            int asked = statusEdits;
            var (r, l) = await Net.Client.Friends();
            busy = false;
            if (r.Ok && SignedIn)
            {
                bool known = State == Load.Ready;
                var fresh = l.Requests.Where(x => !Requested(x.Info.Id)).ToList();
                var yes = l.Friends.Where(x => HasAsked(x.Info.Id) && Friend(x.Info.Id) == null).ToList();
                foreach (var x in yes) Asked.Remove(x.Info.Id);
                Friends.Clear(); Friends.AddRange(l.Friends);
                Requests.Clear(); Requests.AddRange(l.Requests);
                Sent.Clear(); Sent.AddRange(l.Sent);
                Code = l.Code; State = Load.Ready;
                // an answer from before the player's last choice does not undo it
                if (!sending && asked == statusEdits) { Hidden = l.Hidden; Busy = l.Busy; }
                if (fresh.Count > 0 && (known || App?.OpenScreen == ScreenId.Menu))
                    News(fresh.Count == 1 || known ? Lang.F("{0} wants to be your friend.", fresh[0].Info.Name) : Lang.F("{0} friend requests are waiting.", fresh.Count));
                if (known && yes.Count > 0) News(Lang.F("{0} accepted your friend request.", yes[0].Info.Name));
            }
            else if (!r.Ok && State != Load.Ready) State = Load.Offline;
            Changed?.Invoke();
            if (again) { again = false; Refresh(); }
        }

        /// <summary>News about friends: on the menu and in the shop a button leads to the list.</summary>
        static void News(string message)
        {
            var app = App;
            if (app == null) return;
            if (!ListShown && (app.OpenScreen == ScreenId.Menu || app.OpenScreen == ScreenId.Shop)) app.Toast(message, Lang.T("Show"), () => { app.CloseModal(); app.Show(ScreenId.Friends); });
            else app.Toast(message);
        }

        static bool sending;
        static int statusEdits;

        /// <summary>Sets the own status (Online, Busy or Offline): shown at once, then told to the server, the last choice last.</summary>
        public static async void SetStatus(Boot app, FriendState s)
        {
            if (!SignedIn || s == Status) return;
            var known = Status;   // what the server has, once nothing is being sent
            Hidden = s == FriendState.Offline; Busy = s == FriendState.Busy;
            Changed?.Invoke();
            if (sending) return;
            sending = true;
            var me = Net.Client.Me?.Id;
            ApiResult r;
            FriendState sent;
            do
            {
                sent = Status;
                r = await Net.Client.SetStatus(Hidden, Busy);
                if (r.Ok) known = sent;
            }
            while (r.Ok && sent != Status && SignedIn && Net.Client.Me?.Id == me);
            sending = false; statusEdits++;
            if (!r.Ok)
            {
                // never show a status that friends do not see ("Offline" above all)
                Hidden = known == FriendState.Offline; Busy = known == FriendState.Busy;
                app.Toast(Error(r.Error));
                Changed?.Invoke();
            }
            Refresh();
        }

        /// <summary>The sportsmanship board came in with the menu's boards (or was asked for by the friends screen).</summary>
        public static void TakeBoards(Boards b)
        {
            if (b == null) return;
            Top.Clear(); Top.AddRange(b.Fair);
            MyFair = b.MeFair; HasTop = true;
        }

        public static async void LoadBoard()
        {
            if (!Net.Configured) return;
            var b = await Net.Client.Leaderboard();
            if (b == null) return;
            TakeBoards(b);
            Changed?.Invoke();
        }

        // ───────── a friend's call ─────────
        static (string id, string tc, PlayerInfo from)? invite;
        static float inviteAt;

        /// <summary>Every frame: the list is read again now and then where it is shown, and a call waits for a free moment
        /// (no dialog open, no online game running).</summary>
        public static void Tick(Boot app, ScreenId screen)
        {
            float every = ListShown ? ScreenEvery : screen == ScreenId.Menu ? MenuEvery : 0;
            if (every > 0 && SignedIn && Time.unscaledTime - last > every) Refresh();
            if (invite == null) return;
            if (Time.unscaledTime - inviteAt > InviteLives) { invite = null; return; }
            if (app.ModalLayer.childCount > 0 || Intro.Playing || screen == ScreenId.Game && app.Mode == MatchMode.Online && Net.Live != null && Net.Live.Active) return;
            var (id, tc, from) = invite.Value;
            invite = null;
            Sfx.Play(SoundName.GameStart);
            var d = PDialog.Open(app);
            SocialUi.Portrait(d, from, 130).At(0, -40, 130, 130, 0.5f, 1);
            float y = PDialog.Title(d, from.Name, -186, 34, Win.GoldHi);
            SocialUi.Mark(d.Find("Title").GetComponent<Text>(), from.Fair, 40);
            y = PDialog.Text(d, "Message", Lang.F("invites you to a friendly game · {0}", tc), y, L.Body, Win.Ivory);
            y = PDialog.Row(d, y - 8, (Lang.T("Not now"), false, app.CloseModal), (Lang.T("Join"), true, () => { app.CloseModal(); Join(app, id); }));
            PDialog.Finish(d, y);
        }

        static async void Join(Boot app, string matchId)
        {
            var ack = await Net.Client.Send("friend.join", new Dictionary<string, object> { ["matchId"] = matchId });
            if (!ack.Ok) { app.Toast(ack.Error == "invite_invalid" ? Lang.T("The invitation is no longer open.") : Net.LobbyError(ack.Error)); return; }
            LobbyScreen.Kind = LobbyKind.Friend;
            app.Show(ScreenId.Lobby);   // it asks the server for the room
        }

        // ───────── requests ─────────
        /// <summary>Accepts or declines the request of a player; true once it is settled.</summary>
        public static async System.Threading.Tasks.Task<bool> Reply(Boot app, PlayerInfo p, bool accept)
        {
            var r = await Net.Client.AnswerFriend(p.Id, accept);
            if (r.Ok) app.Toast(accept ? Answer("accepted", p.Name) : Lang.F("{0}'s request was declined.", p.Name));
            else if (r.Error != "not_found") { app.Toast(Error(r.Error)); return false; }   // not found: taken back meanwhile
            Requests.RemoveAll(x => x.Info.Id == p.Id);
            Changed?.Invoke();
            Refresh();
            return true;
        }

        /// <summary>Takes back a request this player sent.</summary>
        public static async System.Threading.Tasks.Task TakeBack(Boot app, PlayerInfo p)
        {
            var r = await Net.Client.RemoveFriend(p.Id);
            if (r.Ok)
            {
                Asked.Remove(p.Id);
                Sent.RemoveAll(x => x.Info.Id == p.Id);
                app.Toast(Lang.F("Your request to {0} was taken back.", p.Name));
            }
            else app.Toast(Error(r.Error));
            Refresh();
        }

        public static void Block(Boot app, PlayerInfo p)
            => app.Confirm(Lang.F("Block {0}? You will not meet in the queue, their invites and watch codes will not work for you, and their quick phrases will not reach you.", p.Name), Lang.T("Block"), async () =>
            {
                var r = await Net.Client.Block(p.Id);
                app.Toast(r.Ok ? Lang.F("{0} is blocked.", p.Name) : Error(r.Error));
                if (r.Ok) Asked.Remove(p.Id);
                Refresh();
            });

        /// <summary>Sends a request; true when the button may say so.</summary>
        public static async System.Threading.Tasks.Task<bool> Ask(Boot app, PlayerInfo p)
        {
            var r = await Net.Client.AddFriend(p.Id);
            if (!r.Ok) { app.Toast(Error(r.Error)); return false; }
            if (Json.Str(r.Body, "result") == "sent") Asked.Add(p.Id);
            app.Toast(Answer(Json.Str(r.Body, "result"), p.Name));
            Refresh();
            return true;
        }

        public static string Answer(string result, string name) => result == "accepted" ? name == null ? Lang.T("You are friends now.") : Lang.F("You and {0} are friends now.", name)
            : result == "already" ? Lang.T("You are friends already.") : name == null ? Lang.T("Friend request sent.") : Lang.F("Friend request sent to {0}.", name);

        public static string Error(string code) => Lang.T(code switch
        {
            "account_required" => "Sign in to rate opponents and add friends.",
            "friend_guest" => "This player has no account yet, so they cannot be added.",
            "friend_code_invalid" => "That friend code is not valid.",
            "friend_code_own" => "This is your own code.",
            "friends_full" => "A friend list is full.",
            "rate_limited" => "Too many attempts – wait a moment.",
            "too_short" => "The game was too short to be rated.",
            "too_late" => "Games can be rated for a week.",
            "rated_enough" => "You already rated this player in three games this week.",
            "network" => "No connection to the server.",
            "friend_not_playing" => "Your friend's game is over.",
            "friend_offline" => "Your friend is not here any more.",
            "friend_busy" => "Your friend is in a game.",
            "friend_dnd" => "Your friend is busy and takes no invitations now.",
            "watch_closed" => "The players closed this game to spectators.",
            "watch_full" => "Too many spectators already – try again later.",
            "already_in_match" => "You are already in a game or a room.",
            _ => "It did not work. Try again.",
        });
    }

    public static class SocialUi
    {
        static readonly Color[] PlaceInk = { Theme.Hex("#ffcf4d"), Theme.Hex("#eef4ff"), Theme.Hex("#d9803c") };
        static readonly Color StarOn = Theme.Hex("#f5c95f"), StarOff = Theme.Hex("#4a3d31");
        public static readonly Color Green = Theme.Hex("#7fc47a"), Amber = Theme.Hex("#e8b04a"), Grey = Theme.Hex("#6d6259"), Red = Theme.Hex("#e0705c");

        const float MarkW = 0.8f, MarkGap = 0.26f;   // of the rosette's height
        static string MarkArt(Sportsmanship fair) => "Ui/fair-" + fair.Rosette;

        /// <summary>The rosette of the ten best-rated opponents at the beginning of a name (gold for the first, silver for
        /// the second and third, bronze to the tenth; nothing for everyone else). The label's right edge stays and a centred
        /// name stays centred together with it, so nothing else moves. May be called again when the place changes.</summary>
        public static void Mark(Text name, Sportsmanship fair, float h)
        {
            var rt = name.rectTransform;
            float w = h * MarkW, gap = h * MarkGap, take = w + gap;
            if (rt.Find("FairMark") is Transform old)
            {
                old.name = "Old"; Object.Destroy(old.gameObject);
                rt.sizeDelta += new Vector2(take, 0);
                rt.anchoredPosition -= new Vector2(take * (1 - rt.pivot.x), 0);
            }
            if (fair == null || fair.Rosette == 0) return;
            rt.sizeDelta -= new Vector2(take, 0);
            rt.anchoredPosition += new Vector2(take * (1 - rt.pivot.x), 0);
            var pic = Ui.Picture(rt, "FairMark", Theme.Art(MarkArt(fair)));
            if (name.alignment == TextAnchor.MiddleCenter) pic.rectTransform.At(-Mathf.Min(name.preferredWidth, rt.sizeDelta.x) / 2 - gap - w / 2, 0, w, h);
            else pic.rectTransform.At(-take, 0, w, h, 0, 0.5f);
        }

        /// <summary>The width <see cref="Mark"/> takes from a name.</summary>
        public static float MarkRoom(Sportsmanship fair, float h) => fair == null || fair.Rosette == 0 ? 0 : h * (MarkW + MarkGap);

        /// <summary>The same rosette before a centred name that is being edited; it follows the text.</summary>
        public static void MarkField(InputField input, Sportsmanship fair, float h, float pad)
        {
            if (fair == null || fair.Rosette == 0) return;
            float w = h * MarkW, gap = h * MarkGap, take = w + gap;
            var text = input.textComponent;
            text.rectTransform.Fill(pad + take, 0, pad, 0);
            var ruler = Ui.Label(input.transform, "Ruler", "", text.font, text.fontSize, Color.clear, TextAnchor.MiddleCenter, text.fontStyle);
            ruler.rectTransform.Fill(pad + take, 0, pad, 0);
            var pic = Ui.Picture(ruler.transform, "FairMark", Theme.Art(MarkArt(fair)));
            void Seat(string v)
            {
                ruler.text = v;
                float room = input.GetComponent<RectTransform>().sizeDelta.x - 2 * pad - take;
                pic.rectTransform.At(-Mathf.Min(ruler.preferredWidth, room) / 2 - gap - w / 2, 0, w, h);
            }
            Seat(input.text);
            input.onValueChanged.AddListener(Seat);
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
        public static void CountDot(Transform plate, int n, bool request, bool corner = false)
        {
            if (plate.Find("Count") is Transform old) { old.name = "Old"; Object.Destroy(old.gameObject); }
            if (n == 0 && !request) return;
            var d = Ui.Image(plate, "Count", request ? Win.GoldHi : Theme.Hex("#1d3a1b"), Theme.Circle);
            d.rectTransform.At(corner ? 12 : -12, corner ? 10 : -10, 28, 28, 1, 1);   // a low plate has no room inside
            var c = Ui.Image(d.transform, "Core", Theme.Hex("#2f6b2b"), Theme.Circle);
            c.rectTransform.Fill(2, 2, 2, 2);
            var t = Ui.Label(d.transform, "N", n.ToString(), Theme.BodyBold, 16, Color.white, TextAnchor.MiddleCenter);
            t.rectTransform.Fill();
        }

        // ───────── presence ─────────
        public static readonly FriendState[] OwnStates = { FriendState.Online, FriendState.Busy, FriendState.Offline };
        public static Color StateInk(FriendState s) => s switch { FriendState.Online => Green, FriendState.Busy => Red, FriendState.Playing => Amber, _ => Theme.Hex("#8f8479") };
        public static string StateName(FriendState s) => Lang.T(s switch { FriendState.Online => "Online", FriendState.Busy => "Busy", FriendState.Playing => "In a game", _ => "Offline" });

        /// <summary>A status light; offline is a ring, so the colours are not alone in telling them apart.</summary>
        public static RectTransform Light(Transform parent, FriendState s, float size)
        {
            var d = Ui.Image(parent, "Light", StateInk(s), Theme.Circle);
            d.rectTransform.sizeDelta = new Vector2(size, size);
            if (s == FriendState.Offline) Ui.Image(d.transform, "Hole", Theme.Hex("#15100e"), Theme.Circle).rectTransform.Fill(size * 0.23f, size * 0.23f, size * 0.23f, size * 0.23f);
            return d.rectTransform;
        }

        /// <summary>The own status as three segments: Online, Busy, Offline.</summary>
        public static void StatusSwitch(Transform parent, Boot app, float x, float y, float w, float h)
        {
            var edge = Ui.Image(parent, "Status", Theme.Hex("#6d532a"), Theme.Rounded);
            edge.rectTransform.At(x, y, w, h, 0, 1);
            Ui.Image(edge.transform, "Ground", Theme.Hex("#0d0a08"), Theme.Rounded).rectTransform.Fill(1.5f, 1.5f, 1.5f, 1.5f);
            float sw = (w - 8) / OwnStates.Length;
            for (int i = 0; i < OwnStates.Length; i++)
            {
                var s = OwnStates[i];
                bool on = s == Social.Status;
                var seg = Ui.Image(edge.transform, "Status" + s, on ? Theme.Hex("#4a3a24") : new Color(0, 0, 0, 0.001f), Theme.Rounded, true);
                seg.rectTransform.At(4 + i * sw, 0, sw, h - 8, 0, 0.5f);
                var t = Ui.Label(seg.transform, "Label", StateName(s), Theme.Name, 19, on ? Win.GoldHi : Win.Ivory, TextAnchor.MiddleLeft);
                float tw = Mathf.Min(t.preferredWidth + 2, sw - 44), left = (sw - tw - 24) / 2;
                Light(seg.transform, s, 14).At(left, 0, 14, 14, 0, 0.5f);
                t.rectTransform.At(left + 24, 0, tw, 30, 0, 0.5f);
                var b = seg.gameObject.AddComponent<Button>();
                b.targetGraphic = seg;
                b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); Social.SetStatus(app, s); });
            }
        }

        public static Sprite Face(PlayerInfo p)
        {
            int dash = p.Avatar?.LastIndexOf('-') ?? -1;
            return dash > 0 && int.TryParse(p.Avatar.Substring(dash + 1), out int n) ? Theme.Avatar(p.CivEnum, n) : Theme.Emblem(p.CivEnum);
        }

        public static RectTransform Portrait(Transform parent, PlayerInfo p, float size)
        {
            var r = PlayerFrame.Round(parent, "Portrait", Face(p), size, Catalog.Worn(p.Frame), Theme.Hex(Catalog.Get(p.CivEnum).Primary), true);
            return r;
        }

        // ───────── after a game ─────────
        /// <summary>The rating row of the result window: how was it to play with them, five stars to tap, Add friend. A guest
        /// is told that it takes an account.</summary>
        public static float RateOpponent(RectTransform d, Boot app, PlayerInfo opp, string matchId, int plies, float y, bool roomy = true)
        {
            float w = PDialog.Inner;
            var well = Win.Well(d, "Rate");
            if (!Social.SignedIn)
            {
                well.rectTransform.At(0, y, w, 64, 0.5f, 1);
                var note = Ui.Label(well.transform, "Note", Lang.T("Sign in to rate opponents and add friends."), Theme.Name, L.Min, Win.Text, TextAnchor.MiddleCenter);
                note.rectTransform.Fill(12, 4, 12, 4);
                return y - 72;
            }
            bool friend = Social.Friend(opp.Id) != null, stars = plies >= 2;
            float at = -10;
            if (stars) { StarRow(well.transform, app, opp, matchId, w); at = -130; }
            if (!friend)
            {
                float h = roomy ? 108 : 76;
                FriendRow(Ui.Rect("Friend", well.transform).At(0, at, w - 40, h, 0.5f, 1), app, opp, w - 40, h);
                at -= h;
            }
            if (at > -20) { Object.Destroy(well.gameObject); return y; }
            well.rectTransform.At(0, y, w, -at, 0.5f, 1);
            return y + at - 8;
        }

        static void StarRow(Transform well, Boot app, PlayerInfo opp, string matchId, float w)
        {
            var q = Ui.Label(well, "Question", Lang.F("How was it to play with {0}?", opp.Name), Theme.Name, L.Small, Win.Ivory, TextAnchor.MiddleCenter);
            q.rectTransform.At(0, -10, w - 24, 32, 0.5f, 1);
            var words = Ui.Label(well, "Word", "", Theme.Name, 16, Win.Muted, TextAnchor.MiddleCenter, FontStyle.Italic);
            words.rectTransform.At(0, -100, w - 24, 24, 0.5f, 1);
            var stars = new Image[5];
            void Paint(string end)
            {
                int given = Social.Given.TryGetValue(matchId, out var g) ? g : 0;
                for (int k = 0; k < 5; k++) stars[k].color = k < given ? StarOn : StarOff;
                words.text = given == 0 ? Lang.T("Tap a star – only the average is shown to others")
                    : Lang.T(new[] { "Unpleasant", "Not great", "Fine", "Enjoyable", "A great opponent" }[given - 1]) + end;
                words.color = given == 0 ? Win.Muted : Win.GoldHi;
            }
            async void Give(int n)
            {
                bool had = Social.Given.TryGetValue(matchId, out var before);
                Social.Given[matchId] = n;
                Paint("");
                var r = await Net.Client.RateOpponent(matchId, n);
                if (!r.Ok && Social.Given.TryGetValue(matchId, out var now) && now == n) { if (had) Social.Given[matchId] = before; else Social.Given.Remove(matchId); }
                if (!r.Ok) app.Toast(Social.Error(r.Error));
                if (words != null) Paint("  ·  " + Lang.T("Thank you!"));
            }
            for (int i = 0; i < 5; i++)
            {
                int n = i + 1;
                var hit = Ui.Image(well, "Star" + n, new Color(0, 0, 0, 0.001f), null, true);
                hit.rectTransform.At((i - 2) * 72, -40, 72, 62, 0.5f, 1);
                stars[i] = Ui.Picture(hit.transform, "Pic", Theme.Icon("star"));
                stars[i].rectTransform.At(0, 0, 46, 46);
                var b = hit.gameObject.AddComponent<Button>();
                b.targetGraphic = stars[i];
                b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); Give(n); });
            }
            Paint("");
        }

        /// <summary>The friendship with the opponent under the result: add them, answer their request, or how it stands. It
        /// follows what happens while the window is open.</summary>
        static void FriendRow(RectTransform box, Boot app, PlayerInfo p, float w, float h)
        {
            string shown = null;
            void Paint()
            {
                if (box == null) { Social.Changed -= Paint; return; }
                string now = Social.Friend(p.Id) != null ? "friends" : Social.Requested(p.Id) ? "asks" : Social.HasAsked(p.Id) ? "sent" : "add";
                if (now == shown) return;
                shown = now;
                Ui.Clear(box);
                if (now == "friends")
                {
                    var t = Ui.Label(box, "Friends", Lang.T("You are friends now."), Theme.Name, L.Small, Green, TextAnchor.MiddleCenter, FontStyle.Bold);
                    t.rectTransform.Fill();
                }
                else if (now == "asks")
                {
                    var t = Ui.Label(box, "Asks", Lang.F("{0} wants to be your friend.", p.Name), Theme.Name, h < 100 ? 16 : L.Min, Win.GoldHi, TextAnchor.MiddleCenter);
                    t.rectTransform.At(0, 0, w, h < 100 ? 20 : 28, 0.5f, 1);
                    float ph = h < 100 ? 48 : 68;
                    AnswerRow(box, app, p, 0, -(h - ph - 6), w, ph, null);
                }
                else AddFriend(box, app, p).GetComponent<RectTransform>().At(0, 0, w, 64);
            }
            Social.Changed += Paint;
            Paint();
        }

        /// <summary>Decline and Accept, side by side; <paramref name="done"/> runs once the request is settled.</summary>
        static void AnswerRow(Transform parent, Boot app, PlayerInfo p, float x, float y, float w, float h, System.Action done)
        {
            List<Button> row = null;
            async void Go(bool accept)
            {
                foreach (var b in row) b.interactable = false;
                bool ok = await Social.Reply(app, p, accept);
                if (ok) done?.Invoke();
                else foreach (var b in row) if (b != null) b.interactable = true;
            }
            row = Win.PlateRow(parent, x, y, w, h, L.Min, (Lang.T("Decline"), false, () => Go(false)), (Lang.T("Accept"), true, () => Go(true)));
        }

        /// <summary>The "Add as friend" plate; it says so once the request is on its way.</summary>
        static Button AddFriend(Transform parent, Boot app, PlayerInfo p)
        {
            bool asked = Social.HasAsked(p.Id);
            Button b = null;
            string label = Lang.T(asked ? "Request sent" : "Add as friend");
            b = Win.Plate(parent, "AddFriend", label, false, async () =>
            {
                b.interactable = false;
                bool ok = await Social.Ask(app, p);
                if (b == null) return;
                if (ok) b.SetLabel(Ui.Spaced(Lang.Upper(Lang.T("Request sent")), 1)); else b.interactable = true;
            }, L.Min, "users");
            b.interactable = !asked;
            return b;
        }

        // ───────── a player's card ─────────
        public static void OpenCard(Boot app, PlayerInfo p)
        {
            var d = PDialog.Open(app);
            float y = -56;
            // the board's rows carry no player id: there is nobody to ask there
            bool known = !string.IsNullOrEmpty(p.Id) && Social.SignedIn && p.Id != Net.Client.Me?.Id;
            bool asks = known && Social.Friend(p.Id) == null && Social.Requested(p.Id);
            if (asks) y = PDialog.Text(d, "Asks", Lang.T("Wants to be your friend"), -34, L.Small, Win.GoldHi) - 4;
            Portrait(d, p, 190).At(0, y, 190, 190, 0.5f, 1);
            y -= 212;
            y = PDialog.Title(d, Lang.Upper(p.Name), y, 40, Win.GoldHi);
            Mark(d.Find("Title").GetComponent<Text>(), p.Fair, 46);
            y = PDialog.Text(d, "Civ", Lang.T(Catalog.Get(p.CivEnum).Name) + (p.Title != null ? " · " + Lang.T(Catalog.Title(p.Title).Name) : "") + (p.Mmr > 0 ? $" · {p.Mmr} MMR" : ""), y + 4, L.Small, Theme.Hex("#cdb48c"));
            var well = Win.Well(d, "Fair");
            float h = p.Fair.Rosette > 0 ? 158 : 118;
            well.rectTransform.At(0, y, PDialog.Inner, h, 0.5f, 1);
            var k = Ui.Label(well.transform, "Kicker", Ui.Spaced(Lang.Upper(Lang.T("Sportsmanship")), 1), Theme.BodyBold, L.Min, Win.Gold, TextAnchor.MiddleCenter);
            k.rectTransform.At(0, -10, 400, 26, 0.5f, 1);
            Stars(well.transform, 0, -40, 34, p.Fair.Shown ? p.Fair.Score : 0, 0.5f, 1);
            var t = Ui.Label(well.transform, "Text", FairText(p.Fair), Theme.Name, L.Small, Win.Ivory, TextAnchor.MiddleCenter);
            t.rectTransform.At(0, -80, 400, 28, 0.5f, 1);
            if (p.Fair.Rosette > 0)
            {
                var pl = Ui.Label(well.transform, "Place", Lang.F("Number {0} on the sportsmanship board", p.Fair.Place), Theme.Name, L.Min, PlaceInk[p.Fair.Rosette - 1], TextAnchor.MiddleCenter, FontStyle.Bold);
                pl.rectTransform.At(0, -114, 460, 28, 0.5f, 1);
            }
            y -= h + 14;
            (string, bool, UnityEngine.Events.UnityAction) block = (Lang.T("Block"), false, () => Social.Block(app, p));
            if (known && Social.Friend(p.Id) != null)
                y = PDialog.Row(d, y, (Lang.T("Remove friend"), false, () => app.Confirm(Lang.F("Remove {0} from your friends?", p.Name), Lang.T("Remove"), async () =>
                {
                    var r = await Net.Client.RemoveFriend(p.Id);
                    if (!r.Ok) app.Toast(Social.Error(r.Error));
                    Social.Asked.Remove(p.Id);
                    Social.Refresh();
                })), block);
            else if (asks)
            {
                AnswerRow(d, app, p, PDialog.Pad, y, PDialog.Inner, L.Touch, () => { if (d != null) app.CloseModal(); });
                y = PDialog.Row(d, y - L.Touch - 12, block, (Lang.T("Close"), false, app.CloseModal));
            }
            else if (known)
            {
                AddFriend(d, app, p).GetComponent<RectTransform>().At(0, y, PDialog.Inner, L.Touch, 0.5f, 1);
                y = PDialog.Row(d, y - L.Touch - 12, block, (Lang.T("Close"), true, app.CloseModal));
            }
            if (!known || Social.Friend(p.Id) != null) y = PDialog.Row(d, y, (Lang.T("Close"), true, app.CloseModal));
            PDialog.Finish(d, y);
        }

        // ───────── the pairing ─────────
        /// <summary>The two players of a ranked pairing, one above the other with crossed swords between them.</summary>
        public static float Versus(Transform c, float x, float y, PlayerInfo me, PlayerInfo opp)
        {
            y = Side(c, x, y, me, true);
            var ic = Ui.Picture(c, "Swords", Theme.Icon("swords"));
            ic.color = Win.GoldHi; ic.rectTransform.At(x + SideW / 2 - 22, y - 8, 44, 44, 0, 1);
            return Side(c, x, y - 60, opp, false);
        }

        const float SideW = Boot.PortraitW - 2 * Win.PPad;
        static float Side(Transform c, float x, float y, PlayerInfo p, bool you)
        {
            const float H = 176, W = SideW;
            var box = Ui.Rect("Side" + p.Name, c).At(x, y, W, H, 0, 1);
            PlayerFrame.Plate(box, Theme.Hex(Catalog.Get(p.CivEnum).Primary));
            Portrait(box, p, 126).At(26, 0, 126, 126, 0, 0.5f);
            const float tx = 178;
            var n = Ui.Label(box, "Name", $"{p.Name}{(you ? $"  <size=17><color=#a3927b>{Lang.T("you")}</color></size>" : "")}", Theme.Display, 30, Win.Ivory, TextAnchor.MiddleLeft);
            n.rectTransform.At(tx, 52, W - tx - 12, 40, 0, 0.5f);
            Mark(n, p.Fair, 34);
            var title = Catalog.Title(p.Title);   // the first rank until the server knows one
            var ins = Ui.Picture(box, "Insignia", Theme.Art("Ranks/" + title.Id));
            ins.rectTransform.At(tx - 2, 14, 30, 30, 0, 0.5f);
            var r = Ui.Label(box, "Rank", $"{Lang.T(title.Name)}  ·  <b>{(p.Mmr > 0 ? p.Mmr + " MMR" : Lang.T("First ranked game"))}</b>", Theme.Name, L.Small, Win.GoldHi, TextAnchor.MiddleLeft);
            r.rectTransform.At(tx + 36, 14, W - tx - 48, 30, 0, 0.5f);
            Stars(box, tx, -22, 24, p.Fair.Shown ? p.Fair.Score : 0);
            var ft = Ui.Label(box, "Fair", FairText(p.Fair), Theme.Name, 17, Win.Text, TextAnchor.MiddleLeft);
            ft.rectTransform.At(tx + 148, -22, W - tx - 152, 28, 0, 0.5f);
            if (p.Fair.Rosette > 0)
            {
                var pl = Ui.Label(box, "Place", Lang.F("Sportsmanship board: number {0}", p.Fair.Place), Theme.Name, 17, PlaceInk[p.Fair.Rosette - 1], TextAnchor.MiddleLeft, FontStyle.Bold);
                pl.rectTransform.At(tx, -54, W - tx - 12, 26, 0, 0.5f);
            }
            return y - H;
        }
    }

    /// <summary>Friends: who is here, who is playing (and may be watched), requests; the sportsmanship board. A phone shows
    /// one of the two at a time, a wide window both side by side.</summary>
    public class FriendsScreen : ScreenBase
    {
        const float W = Boot.PortraitW, Pad = Win.PPad, Inner = W - 2 * Pad;
        bool board;
        /// <summary>The friend's game on its way to the screen.</summary>
        string watching;
        bool asking;
        /// <summary>Set on phones: the list is a sheet over the main menu, and this closes it.</summary>
        public System.Action Close;

        public override void Build()
        {
            Social.ListShown = true;
            Social.Changed += OnChanged;
            if (Net.Configured) { Net.Client.State += OnView; Net.Connect(); }
            Paint();
            Social.Refresh();
            Social.LoadBoard();
        }

        public override void Leave()
        {
            Social.ListShown = false;
            Social.Changed -= OnChanged;
            if (Net.Configured) Net.Client.State -= OnView;
        }

        public override bool OnEscape() { app.Show(ScreenId.Menu); return true; }
        void OnChanged() { if (root != null) Paint(); }

        void Paint()
        {
            Ui.Clear(root);
            if (Close != null) { Sheet(); return; }
            var f = Win.Build(root, Lang.T("Friends"), Lang.T("Players"), Lang.T("Friends"), () => app.Show(ScreenId.Menu), 2 * W + 40);
            float h = Boot.Canvas.y - Win.BarH - Win.Bottom - Win.HeadH - Win.FootH;
            RectTransform Column(string name, float x)
            {
                var c = Win.Scroll(f.Body, name, x, 0, W, h, out var s);
                c.sizeDelta = new Vector2(0, h);
                s.verticalScrollbarVisibility = ScrollRect.ScrollbarVisibility.AutoHide;
                return c;
            }
            var l = Column("List", 0);
            Win.EndScroll(l, List(l, -26));
            var b = Column("Board", W + 40);
            Win.EndScroll(b, Board(b, -26));
            bool here = Social.State == Social.Load.Ready;
            if (here) Win.Status(f, Social.Friends.Count == 0 ? Lang.T("No friends yet") : Lang.F("{0} of {1} friends are here", Social.OnlineCount, Social.Friends.Count),
                Lang.T(Social.Status switch { FriendState.Offline => "Your friends see you as offline.", FriendState.Busy => "Your friends see you online, but cannot invite you.", _ => "Your friends see you online and can invite you." }));
            else Win.Status(f, Lang.T("Friends"), "");
            var acts = Win.Actions(f, (Lang.T("Back"), false, () => app.Show(ScreenId.Menu)), MainAct());
            acts[1].interactable = here || Social.State == Social.Load.Guest;
        }

        (string, bool, UnityEngine.Events.UnityAction) MainAct()
            => Social.State == Social.Load.Guest ? (Lang.T("Sign in"), true, SignIn) : (Lang.T("Add friend"), true, (UnityEngine.Events.UnityAction)AddFriend);

        /// <summary>The phone form: a sheet over the menu with the own status, the list (or the sportsmanship board), the own
        /// code, and Ranking · Add friend.</summary>
        void Sheet()
        {
            // the sheet's body starts 36 units from the canvas edge; the rows keep the list's own margin (Pad)
            const float Left = Pad - 36, FootRow = 70, CodeH = 38;
            float height = Mathf.Min(Boot.Canvas.y - 150, 880), bh = height - 94;
            var body = Phone.Sheet(root, Lang.T(board ? "Sportsmanship" : "Friends"), height, Close);
            bool here = Social.State == Social.Load.Ready, code = here && !board && Social.Code.Length > 0;
            float y = -38;   // under the closing cross
            if (here && !board) { SocialUi.StatusSwitch(body, app, Left, y, Inner, 60); y -= 72; }
            float foot = FootRow + 10 + (code ? CodeH : 0);
            var c = Win.Scroll(body, "List", -36, y, W, bh + y - foot, out var sc, board ? "board" : "");
            c.sizeDelta = new Vector2(0, bh + y - foot);
            sc.verticalScrollbarVisibility = ScrollRect.ScrollbarVisibility.AutoHide;
            var bar = (RectTransform)sc.verticalScrollbar.transform;
            bar.sizeDelta = new Vector2(5, 0); bar.anchoredPosition = new Vector2(-15, 0);
            Win.EndScroll(c, board ? Board(c, -6) : List(c, -6));
            if (code)
            {
                var t = Ui.Label(body, "Code", Lang.F("Your code: {0}", $"<color=#f2cf86>{Social.Code}</color>"), Theme.Name, L.Min, Win.Text, TextAnchor.MiddleCenter);
                t.rectTransform.At(Left, -(bh - FootRow - CodeH), Inner, 30, 0, 1);
            }
            var acts = Win.PlateRow(body, Left, -(bh - FootRow), Inner, FootRow, 17, (Lang.T(board ? "Friends" : "Ranking"), false, () => { board = !board; Paint(); }), MainAct());
            acts[1].interactable = here || Social.State == Social.Load.Guest;
        }

        void SignIn() { AccountScreen.OpenTab = AccountScreen.Tab.Account; AccountScreen.BackTo = ScreenId.Friends; app.Show(ScreenId.Account); }

        void AddFriend()
        {
            var d = PDialog.Open(app);
            float y = PDialog.Kicker(d, Lang.T("Add friend"), -28);
            y = PDialog.Text(d, "Hint", Lang.T("Enter your friend's code, or give them yours."), y, L.Small, Win.Ivory);
            string code = "";
            var field = Win.Field(d, "Code", "", "ABCD-2345", 12);
            field.GetComponent<RectTransform>().At(0, y, PDialog.Inner, 72, 0.5f, 1);
            field.onValueChanged.AddListener(v => code = v);
            y -= 90;
            y = PDialog.Text(d, "Mine", Lang.F("Your code: {0}", $"<b><color=#e6c98d>{Social.Code}</color></b>"), y, L.Body, Win.Text);
            Button send = null;
            async void Send()
            {
                var c = OnlineRules.NormalizeInvite(code);
                if (c == null) { app.Toast(Social.Error("friend_code_invalid")); return; }
                send.interactable = false;
                var r = await Net.Client.AddFriendByCode(c);
                app.Toast(r.Ok ? Social.Answer(Json.Str(r.Body, "result"), null) : Social.Error(r.Error));
                if (r.Ok) Social.Refresh();
                if (send == null) return;
                if (r.Ok) app.CloseModal(); else send.interactable = true;
            }
            send = PDialog.RowButtons(d, y - 6, (Lang.T("Copy my code"), false, () => { GUIUtility.systemCopyBuffer = Social.Code; app.Toast(Lang.T("Friend code copied.")); }), (Lang.T("Send request"), true, Send))[1];
            PDialog.Finish(d, y - 6 - L.Touch - 12);
        }

        float List(RectTransform c, float y)
        {
            if (Social.State != Social.Load.Ready)
            {
                string text = Social.State == Social.Load.Guest ? "Friends need an account. Sign in once with Google or Apple; your progress stays."
                    : Social.State == Social.Load.Offline ? "The friend list needs a connection to the game server." : "Loading your friends…";
                y = Win.PSection(c, Lang.T("Friends"), y);
                return Win.Para(c, "Note", Lang.T(text), Pad, y - 6, Inner, L.Body, Win.Text);
            }
            if (Social.Requests.Count > 0)
            {
                y = Win.PSection(c, Lang.T("Friend requests"), y);
                foreach (var r in Social.Requests)
                {
                    // the answer stands under the player: two plates of one size
                    const float Answers = 74;
                    var p = r.Info;
                    var box = Row(c, y, p, Lang.T("Wants to be your friend"), Win.GoldHi, null, 112 + Answers, Answers / 2);
                    foreach (var b in Win.PlateRow(box, 14, -112, Inner - 28, 62, 17, (Lang.T("Decline"), false, () => Settle(() => Social.Reply(app, p, false))), (Lang.T("Accept"), true, () => Settle(() => Social.Reply(app, p, true)))))
                        b.interactable = !asking;
                    y -= 122 + Answers;
                }
                y -= 8;
            }
            // on the sheet the status and the code have their own places
            if (Close == null)
            {
                y = Win.PSection(c, Lang.T("Your status"), y, Lang.F("Your code: {0}", Social.Code));
                SocialUi.StatusSwitch(c, app, Pad, y, Inner, 60);
                y -= 78;
            }
            if (Social.Friends.Count == 0) y = Win.PSection(c, Lang.T("Friends"), y);
            if (Social.Friends.Count == 0) y = Win.Para(c, "None", Lang.T("No friends yet. Add someone after a game, or give a friend your code."), Pad, y - 6, Inner, L.Body, Win.Text) - 12;
            int Order(FriendState st) => st == FriendState.Online ? 0 : st == FriendState.Playing ? 1 : 2;
            y = Group(c, y, "Online", Social.Friends.Where(p => p.State != FriendState.Offline).OrderBy(p => Order(p.State)).ToList());
            y = Group(c, y, "Offline", Social.Friends.Where(p => p.State == FriendState.Offline).OrderBy(p => p.LastSeenMinutes < 0 ? int.MaxValue : p.LastSeenMinutes).ToList());
            if (Social.Sent.Count == 0) return y;
            y = Win.PSection(c, Lang.T("Requests you sent"), y);
            foreach (var r in Social.Sent)
            {
                float h = Close != null ? 100 : 118;
                var p = r.Info;
                Side(Row(c, y, p, Lang.T("Waiting for an answer"), Win.Muted, null, h), "TakeBack", "Take back", null, false, () => Settle(() => Social.TakeBack(app, p)));
                y -= h + 10;
            }
            return y - 8;
        }

        float Group(RectTransform c, float y, string title, List<SocialPlayer> players)
        {
            if (players.Count == 0) return y;
            float h = Close != null ? 100 : 118;
            y = Win.PSection(c, Lang.T(title), y, players.Count.ToString());
            foreach (var p in players)
            {
                string line = p.State == FriendState.Playing ? $"{Lang.T("In a game")} · {Lang.T(p.GameKind == "ranked" ? "ranked" : "private room")} {p.GameTc}"
                    : p.State != FriendState.Offline || p.LastSeenMinutes < 0 ? SocialUi.StateName(p.State) : Ago(p.LastSeenMinutes);
                var box = Row(c, y, p.Info, line, p.State == FriendState.Offline ? Win.Muted : SocialUi.StateInk(p.State), p.State, h);
                var who = p;
                if (p.State == FriendState.Playing && p.CanWatch) Side(box, "Watch", "Watch", "eye", true, () => Watch(who.Info.Id));
                else if (p.State == FriendState.Online) Side(box, "Invite", "Invite", "swords", false, () => { LobbyScreen.Kind = LobbyKind.Friend; LobbyScreen.Invited = who.Info; app.Show(ScreenId.Lobby); });
                y -= h + 10;
            }
            return y - 8;
        }

        /// <summary>One answer at a time; the plates rest until it is through.</summary>
        async void Settle(System.Func<System.Threading.Tasks.Task> act)
        {
            if (asking) return;
            asking = true; Paint();
            await act();
            asking = false;
            if (root != null) Paint();
        }

        /// <summary>Opens the friend's running game (read only, a few seconds behind, while it is open to spectators).</summary>
        async void Watch(string id)
        {
            if (asking) return;
            asking = true;
            var ack = await Net.Client.Send("friend.watch", new Dictionary<string, object> { ["playerId"] = id });
            asking = false;
            if (root == null) return;
            if (!ack.Ok) { app.Toast(Social.Error(ack.Error)); Social.Refresh(); return; }
            Net.WatchFriend = id;
            watching = ack.Match?.Id ?? ack.Watching;
            if (ack.Match != null) OnView(ack.Match);
            else app.Toast(Lang.T("Connecting to the game…"));
        }

        void OnView(MatchView v)
        {
            if (root == null || !v.Spectating || v.Id != watching) return;
            watching = null;
            Net.Live = v; app.Mode = MatchMode.Online; app.Show(ScreenId.Game);
        }

        void Side(RectTransform box, string name, string label, string icon, bool gold, UnityEngine.Events.UnityAction act)
            => Win.Plate(box, name, Lang.T(label), gold, act, 15, icon).GetComponent<RectTransform>().At(-12, 0, 150, 64, 1, 0.5f);

        static string Ago(int min) => min < 1 ? Lang.T("Just now") : min < 60 ? Lang.F("{0} minutes ago", min) : min < 1440 ? Lang.F("{0} hours ago", min / 60) : Lang.F("{0} days ago", min / 1440);

        RectTransform Row(RectTransform c, float y, PlayerInfo p, string line, Color ink, FriendState? state, float h, float up = 0)
        {
            var row = Ui.Panel(c, "Row" + p.Name, Theme.Hex("#1c1511", 0.85f), true).rectTransform;
            row.At(Pad, y, Inner, h, 0, 1);
            var b = row.gameObject.AddComponent<Button>();
            b.targetGraphic = row.GetComponent<Image>();
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); SocialUi.OpenCard(app, p); });
            var face = SocialUi.Portrait(row, p, 80);
            face.At(20, up, 80, 80, 0, 0.5f);
            if (state != null)
            {
                var edge = Ui.Image(face, "Dot", Theme.Hex("#17110e"), Theme.Circle);
                edge.rectTransform.At(0, 2, 24, 24, 1, 0);
                SocialUi.Light(edge.transform, state.Value, 18).At(0, 0, 18, 18);
            }
            var n = Ui.Label(row, "Name", p.Name, Theme.Name, L.Body, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
            n.rectTransform.At(120, up + 30, 270, 32, 0, 0.5f);
            SocialUi.Mark(n, p.Fair, 29);
            var s = Ui.Label(row, "State", line, Theme.Name, 17, ink, TextAnchor.MiddleLeft);
            s.rectTransform.At(120, up, 270, 26, 0, 0.5f);
            SocialUi.Stars(row, 120, up - 30, 17, p.Fair.Shown ? p.Fair.Score : 0);
            var t = Ui.Label(row, "Score", p.Fair.Shown ? p.Fair.Score.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) : Lang.T("Not rated yet"), Theme.Name, 16, Win.Text, TextAnchor.MiddleLeft);
            t.rectTransform.At(226, up - 30, 160, 24, 0, 0.5f);
            return row;
        }

        float Board(RectTransform c, float y)
        {
            y = Win.PSection(c, Lang.T("Sportsmanship board"), y, Lang.T("Average of 5 stars"));
            if (Social.Top.Count == 0) return Win.Para(c, "None", Lang.T(Social.HasTop ? "Nobody has enough ratings yet. The first ten players appear here." : "The board needs a connection to the game server."), Pad, y - 6, Inner, L.Body, Win.Text);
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
                SocialUi.Mark(n, info.Fair, 29);
                var m = Ui.Label(row, "Votes", $"{Lang.T(Catalog.Get(info.CivEnum).Name)} · {Lang.F("{0} ratings", info.Fair.Votes)}", Theme.Name, 17, Win.Muted, TextAnchor.MiddleLeft);
                m.rectTransform.At(162, -18, 230, 26, 0, 0.5f);
                var s = Ui.Label(row, "Score", info.Fair.Score.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture), Theme.Display, 30, Win.GoldHi, TextAnchor.MiddleRight);
                s.rectTransform.At(-20, 16, 120, 36, 1, 0.5f);
                SocialUi.Stars(row, -20, -20, 18, info.Fair.Score, 1);
                y -= 112;
            }
            var me = Social.MyFair;
            if (me != null && me.Place > Social.Top.Count) y = Win.Para(c, "Mine", Lang.F("You are number {0} with {1}.", me.Place, me.Score.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture)), Pad, y - 4, Inner, L.Small, Win.GoldHi) - 4;
            return Win.Para(c, "Order", Lang.T("The order considers the average and how many players gave it. The first ten carry the rosette before their name."), Pad, y - 4, Inner, L.Min, Win.Muted);
        }
    }
}
