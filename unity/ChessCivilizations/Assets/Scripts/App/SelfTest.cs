// Compiled only into the emulator build (Editor/BuildAndroid.cs, "-androidArch x86_64"): never in a store build.
// Started with the intent extra "selftest" it drives the game on its own and writes lines "[selftest] …" to the log:
//   run    how long every screen takes to open (three rounds) and whether a choice moves the list it sits in
//   phone, desk   a filled menu in that layout, for pictures (made-up friends; nothing is sent); phonestatus, deskstatus:
//                 with the choice of the own status open
//   phone_stats, desk_collection, phone_worn_crown …   one screen in Turkish, for pictures (see Poses)
#if CHESS_SELFTEST
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public class SelfTest : MonoBehaviour
    {
        static string mode;
        Boot app;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        static void Prepare()
        {
#if UNITY_ANDROID && !UNITY_EDITOR
            using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
            using var intent = player.GetStatic<AndroidJavaObject>("currentActivity").Call<AndroidJavaObject>("getIntent");
            mode = intent.Call<string>("getStringExtra", "selftest");
#endif
            if (string.IsNullOrEmpty(mode)) return;
            // a finished profile that may use everything, no film
            Store.Load();
            var p = Store.Profile;
            p.username = "Bozkurt"; p.onboarded = true;
            p.progress.hasRating = true;
            p.progress.rating = new RatingMirror { mmr = 1248, peak = 1400, games = 31, wins = 18, losses = 10, draws = 3, hasRecord = true };
            Store.Settings.introVideo = false;
            Store.Settings.phoneLayout = mode.StartsWith("desk") ? 2 : 0;
            if (mode.Contains("_")) Store.Settings.language = "tr";
            Store.SaveProfile(); Store.SaveSettings();
        }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Begin() { if (!string.IsNullOrEmpty(mode)) new GameObject("SelfTest").AddComponent<SelfTest>(); }

        static void Log(string s) => UnityEngine.Debug.Log("[selftest] " + s);

        IEnumerator Start()
        {
            yield return new WaitForSecondsRealtime(8);
            app = FindFirstObjectByType<Boot>();
            if (mode != "run") { yield return Pose(); yield break; }
            yield return Times();
            yield return Scrolls();
            Log("END");
        }

        IEnumerator Pose()
        {
            // offline the friend list would close again; this runs before the menu paints
            Social.Changed += () => Social.State = Social.Load.Ready;
            Social.State = Social.Load.Ready;
            Social.Code = "KURT2345";
            (string name, Civ civ, FriendState state)[] all = { ("Ares", Civ.Roman, FriendState.Online), ("Hana", Civ.Japanese, FriendState.Playing), ("Nefer", Civ.Egyptian, FriendState.Offline) };
            Social.Friends.Clear();
            foreach (var (name, civ, state) in all)
                Social.Friends.Add(new SocialPlayer { Info = new PlayerInfo { Id = name, Name = name, Civ = Catalog.Get(civ).Key, Mmr = 1100 }, State = state });
            if (mode.Contains("_")) { Poses(mode.Split('_').Skip(1).ToArray()); yield return new WaitForSecondsRealtime(1); Log("POSED " + mode); yield break; }
            app.Show(ScreenId.Menu);
            yield return new WaitForSecondsRealtime(1);
            if (mode.EndsWith("status")) Press("OwnStatus");
            Log("POSED " + mode);
        }

        /// <summary>One screen of a player with some games behind them ("phone_stats", "desk_road" …).</summary>
        void Poses(string[] what)
        {
            var p = Store.Profile;
            p.progress.tutorial = 240; p.progress.single = 1480; p.progress.vs = 1010;
            p.progress.rating = new RatingMirror { mmr = 1432, peak = 1452, games = 41, wins = 24, losses = 13, draws = 4, hasRecord = true };
            p.matches = 64; p.victories = 38; p.draws = 7; p.defeats = 19; p.checkmates = 27;
            p.progress.Inc("lessons.completions", 7);
            foreach (var l in new[] { "castle-kingside", "castle-queenside", "en-passant", "promotion" }) p.progress.AddTo("lessons", l);
            p.progress.AddTo("lessonsFlawless", "castle-kingside");
            ProgressEngine.Settle(p.progress, "2026-12-20T10:00:00.000Z");
            p.history.Clear();
            (string mode, string outcome, Civ civ, int moves, int points, string date)[] games = { ("single", "victory", Civ.Roman, 34, 40, "2026-12-23 14:11"), ("ranked", "defeat", Civ.Japanese, 41, 8, "2026-12-22 19:11"), ("ranked", "victory", Civ.Egyptian, 28, 30, "2026-12-22 00:11"), ("ranked", "draw", Civ.Roman, 62, 15, "2026-12-21 05:11"), ("vsLocal", "victory", Civ.Japanese, 31, 25, "2026-12-20 10:11") };
            foreach (var g in games) p.history.Add(new MatchRecord { mode = g.mode, outcome = g.outcome, opponentCiv = (int)g.civ, opponentName = g.mode == "ranked" ? "Hana" : "", moves = g.moves, points = g.points, date = g.date, difficulty = 2, reason = "checkmate" });
            bool worn = what[0] == "worn";   // "worn_crown", "worn_crown_game", "worn_laurel_card": the finest frames where they are seen
            if (worn) { p.progress.rating.peak = 1850; p.frameId = what[1]; }
            p.Normalize();
            string where = what.Length > 2 ? what[2] : "";
            if (where == "game") { app.Mode = MatchMode.Single; app.Show(ScreenId.Game); return; }
            if (worn && where != "card") { app.Show(ScreenId.Menu); return; }
            if (what[0] == "menu") { app.Show(ScreenId.Menu); if (what.Length > 1 && what[1] == "ranked") Press("TabRanked"); else if (what.Length > 1 && what[1] == "status") Press("OwnStatus"); return; }
            if (what[0] == "account")   // signed in with Apple, the address hidden
                typeof(NetClient).GetProperty("Account").SetValue(Net.Client, new AccountInfo { Provider = "apple", Email = "d7k2x9@privaterelay.appleid.com", Since = 1766188800000 });
            app.Show(what[0] switch { "settings" => ScreenId.Settings, "shop" => ScreenId.Shop, "account" => ScreenId.Account, _ => ScreenId.Profile });
            int tab = System.Array.IndexOf(new[] { "road", "stats", "collection", "achievements" }, what[0]);
            if (tab > 0) Press(mode.StartsWith("desk") ? "Mode" + tab : "Tab" + tab);
            if (worn || what.Length < 2) return;
            // a second word presses the button of that name ("road_Framecrown"); "end" scrolls the list to its end
            if (what[1] != "end") { Press(what[1]); return; }
            var s = Longest();
            if (s != null) s.content.anchoredPosition = new Vector2(s.content.anchoredPosition.x, Mathf.Max(0, s.content.rect.height - s.viewport.rect.height));
        }

        // ───────── opening times ─────────
        static readonly ScreenId[] Tour = { ScreenId.Profile, ScreenId.Menu, ScreenId.Settings, ScreenId.Menu, ScreenId.Shop, ScreenId.Menu, ScreenId.MatchSetup, ScreenId.Menu, ScreenId.Lessons, ScreenId.Menu, ScreenId.Game };

        IEnumerator Times()
        {
            var w = Stopwatch.StartNew();
            Sfx.Play(SoundName.Select); Log($"first tap sound {w.Elapsed.TotalMilliseconds:0} ms");
            for (int round = 1; round <= 3; round++)
            {
                double sum = 0, worst = 0;
                foreach (var id in Tour)
                {
                    app.Mode = MatchMode.Single;
                    w.Restart();
                    app.Show(id);
                    double build = w.Elapsed.TotalMilliseconds, longest = 0, all = 0;
                    // the frames after it, until the screen stands still
                    for (int i = 0; i < 20; i++)
                    {
                        w.Restart();
                        yield return null;
                        double ms = w.Elapsed.TotalMilliseconds;
                        if (i == 0) build += ms;   // the frame that draws the new screen belongs to opening it
                        else if (ms > longest) longest = ms;
                        all += ms;
                    }
                    sum += build + longest; worst = System.Math.Max(worst, System.Math.Max(build, longest));
                    Log($"round {round} {id}: open {build:0} ms, longest later frame {longest:0} ms");
                    yield return new WaitForSecondsRealtime(0.6f);
                }
                Log($"ROUND {round} mean {sum / Tour.Length:0} ms, worst frame {worst:0} ms");
            }
        }

        // ───────── a choice must not move the list ─────────
        IEnumerator Scrolls()
        {
            int tested = 0, moved = 0;
            (string name, System.Action open)[] screens =
            {
                ("Profile", () => app.Show(ScreenId.Profile)),
                ("Collection", () => { app.Show(ScreenId.Profile); Press("Tab2"); }),
                ("Settings", () => app.Show(ScreenId.Settings)),
                ("Setup", () => { app.Mode = MatchMode.Single; app.Show(ScreenId.MatchSetup); }),
                ("Setup two players", () => { app.Mode = MatchMode.Hotseat; app.Show(ScreenId.MatchSetup); }),
                ("Shop", () => app.Show(ScreenId.Shop)),
                ("Lobby", () => { LobbyScreen.Kind = LobbyKind.Friend; app.Show(ScreenId.Lobby); }),
                ("First steps", () => app.Show(ScreenId.Onboarding)),
            };
            foreach (var (name, open) in screens)
            {
                open();
                for (int i = 0; i < 6; i++) yield return null;
                string here = app.ScreenLayer.GetChild(app.ScreenLayer.childCount - 1).name;
                var names = new List<string>();
                var s0 = Longest();
                if (s0 != null) foreach (var b in s0.content.GetComponentsInChildren<Button>()) if (b.interactable && !names.Contains(b.name) && !b.name.Contains("Phone")) names.Add(b.name);
                var off = new List<string>();
                foreach (var n in names)
                {
                    var s = Longest();
                    var b = s == null ? null : s.content.GetComponentsInChildren<Button>().FirstOrDefault(x => x.name == n);
                    if (b == null) continue;
                    float room = s.content.rect.height - s.viewport.rect.height;
                    if (room < 40) continue;
                    // every other choice near the top edge, the rest in the middle, as a player may have them when tapping
                    float mid = -s.content.InverseTransformPoint(b.transform.position).y;
                    float at = Mathf.Clamp(mid - (names.IndexOf(n) % 2 == 0 ? 60 : s.viewport.rect.height / 2), 0, room);
                    s.content.anchoredPosition = new Vector2(s.content.anchoredPosition.x, at);
                    for (int i = 0; i < 3; i++) yield return null;
                    float before = b.transform.position.y;
                    EventSystem.current.SetSelectedGameObject(b.gameObject);   // a real tap does this first
                    b.onClick.Invoke();
                    for (int i = 0; i < 5; i++) yield return null;
                    bool away = app.ScreenLayer.GetChild(app.ScreenLayer.childCount - 1).name != here || app.ModalLayer.childCount > 0;
                    if (away) { app.CloseModal(); open(); for (int i = 0; i < 5; i++) yield return null; continue; }
                    s = Longest();
                    if (s == null) continue;
                    tested++;
                    // the choice itself must still stand where it was tapped; one that is gone leaves the list where it stood
                    var same = s.content.GetComponentsInChildren<Button>().FirstOrDefault(x => x.name == n);
                    float by = same != null ? (same.transform.position.y - before) / s.content.lossyScale.y
                        : s.content.anchoredPosition.y - Mathf.Min(at, Mathf.Max(0, s.content.rect.height - s.viewport.rect.height));
                    if (Mathf.Abs(by) > 4) { moved++; off.Add($"{n} {by:0}"); }
                }
                Log($"scroll {name}: {names.Count} choices, moved {off.Count} {string.Join(", ", off.Take(6))}");
            }
            Log($"SCROLL tested {tested} moved {moved}");
        }

        void Press(string name) => app.ScreenLayer.GetChild(app.ScreenLayer.childCount - 1).GetComponentsInChildren<Button>().First(b => b.name == name).onClick.Invoke();

        /// <summary>The list with the most to scroll on the newest screen.</summary>
        ScrollRect Longest() => app.ScreenLayer.GetChild(app.ScreenLayer.childCount - 1).GetComponentsInChildren<ScrollRect>()
            .Where(s => s.vertical && s.viewport != null).OrderByDescending(s => s.content.rect.height - s.viewport.rect.height).FirstOrDefault();
    }
}
#endif
