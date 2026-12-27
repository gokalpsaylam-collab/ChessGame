// The Unity profile ↔ the shared cloud save (web: src/online/cloudSave.ts and src/profile/cloudProfile.ts).
//
// One JSON document per account, the same one the web game reads and writes, version 1:
//   { v, updatedAt, profile{username, civ, avatar, look, menuThemeId, ranks, onboarded, createdAt},
//     stats, history[], progress{points, awards, counters, sets, lessons, processed, unlocksSeen},
//     puzzles{solved} }
// The server joins what every device sends (the larger number wins, lists are united; the profile block
// comes from the newer updatedAt) and answers with the result. The rating is not in it: the server's MMR
// is the account's and comes with every connect.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace ChessCiv.Core
{
    public static class CloudSave
    {
        public const int Version = 1;
        const int HistoryLimit = 50;

        static string CivKey(int i) => Catalog.Get((Civ)Math.Clamp(i, 0, 3)).Key;
        static int CivIndex(string key)
        {
            for (int i = 0; i < 4; i++) if (CivKey(i) == key) return i;
            return 0;
        }

        /// <summary>A save the server (or a device) sent, or null when it is not one this version reads.</summary>
        public static Dictionary<string, object> Read(object raw)
        {
            if (!(raw is Dictionary<string, object> d)) return null;
            if (Json.Int(d, "v") != Version || Json.Obj(d, "profile") == null || Json.Obj(d, "progress") == null) return null;
            return d;
        }

        /// <summary>The profile block without the ranks that only follow the level: what the change time is about. (A level
        /// reached on another device must not make this device's older name and looks the newest.)</summary>
        public static string StampBlock(Profile p)
        {
            var b = ProfileBlock(p);
            var ranks = Json.Obj(b, "ranks");
            for (int i = 0; i < 4; i++) if (!p.ranks[i].chosen) Json.Obj(ranks, CivKey(i)).Remove("titleId");
            return Json.Write(b);
        }

        /// <summary>Who the player looks like: name, civilization, avatar, looks, titles (its change time decides which device wins).</summary>
        public static Dictionary<string, object> ProfileBlock(Profile p)
        {
            p.Normalize();
            var ranks = new Dictionary<string, object>();
            for (int i = 0; i < 4; i++)
            {
                var r = new Dictionary<string, object> { ["titleId"] = p.ranks[i].titleId, ["frameId"] = p.ranks[i].frameId };
                if (p.ranks[i].chosen) r["chosen"] = true;
                ranks[CivKey(i)] = r;
            }
            return new Dictionary<string, object>
            {
                ["username"] = p.username,
                ["civ"] = CivKey(p.civ),
                ["avatar"] = p.avatar,
                ["look"] = new Dictionary<string, object> { ["board"] = p.look.board, ["hall"] = p.look.hall, ["pieces"] = p.look.pieces },
                ["menuThemeId"] = p.menuThemeId,
                ["ranks"] = ranks,
                ["onboarded"] = p.onboarded,
                ["createdAt"] = p.createdAt,
            };
        }

        /// <summary>A record's time as UTC ISO 8601 (older records only have the local "yyyy-MM-dd HH:mm").</summary>
        public static string RecordAt(MatchRecord r)
        {
            if (!string.IsNullOrEmpty(r.at)) return r.at;
            if (DateTime.TryParseExact(r.date ?? "", "yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.AssumeLocal, out var local))
                return local.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);
            return "";
        }

        public static Dictionary<string, object> ToCloud(Profile p, IDictionary<string, bool> puzzles, long updatedAt)
        {
            p.Normalize();
            var pr = p.progress;
            var history = new List<object>();
            foreach (var h in p.history)
            {
                var at = RecordAt(h);
                if (at.Length == 0) continue;
                history.Add(new Dictionary<string, object>
                {
                    ["at"] = at,
                    // a friend game is an online game too (the web keeps both as "ranked")
                    ["mode"] = h.mode == "friend" ? "ranked" : h.mode == "vsLocal" || h.mode == "ranked" ? h.mode : "single",
                    ["civ"] = CivKey(h.civ < 0 ? p.civ : h.civ),
                    ["opponentCiv"] = CivKey(h.opponentCiv),
                    ["color"] = h.color == (int)Side.Black ? "b" : "w",
                    ["outcome"] = h.outcome == "victory" || h.outcome == "defeat" ? h.outcome : "draw",
                    ["reason"] = h.reason ?? "",
                    ["moves"] = Math.Max(0, h.moves),
                    ["points"] = Math.Max(0, h.points),
                });
            }
            var counters = new Dictionary<string, object>();
            foreach (var c in pr.counters) counters[c.key] = c.value;
            var sets = new Dictionary<string, object>();
            foreach (var s in pr.sets) sets[s.key] = s.values.Cast<object>().ToList();
            var lessons = new Dictionary<string, object>();
            foreach (var c in pr.lessons) lessons[c.key] = c.value;
            var solved = new Dictionary<string, object>();
            foreach (var kv in puzzles ?? new Dictionary<string, bool>()) solved[kv.Key] = kv.Value;
            return new Dictionary<string, object>
            {
                ["v"] = Version,
                ["updatedAt"] = updatedAt,
                ["profile"] = ProfileBlock(p),
                ["stats"] = new Dictionary<string, object> { ["matches"] = p.matches, ["victories"] = p.victories, ["defeats"] = p.defeats, ["draws"] = p.draws, ["checkmates"] = p.checkmates },
                ["history"] = history.Take(HistoryLimit).ToList(),
                ["progress"] = new Dictionary<string, object>
                {
                    ["points"] = new Dictionary<string, object> { ["tutorial"] = pr.tutorial, ["single"] = pr.single, ["vs"] = pr.vs },
                    ["awards"] = pr.awards.Select(a => (object)new Dictionary<string, object> { ["achievementId"] = a.achievementId, ["tier"] = a.tier, ["points"] = a.points, ["at"] = a.at }).ToList(),
                    ["counters"] = counters,
                    ["sets"] = sets,
                    ["lessons"] = lessons,
                    ["processed"] = pr.processed.Cast<object>().ToList(),
                    ["unlocksSeen"] = pr.unlocksSeen.Cast<object>().ToList(),
                },
                ["puzzles"] = new Dictionary<string, object> { ["solved"] = solved },
            };
        }

        /// <summary>A profile made from a save. `current` gives what the save does not carry: the rating mirror (kept
        /// for the same account, dropped with `newAccount` until the server sends the account's own) and the
        /// details of records this device made (the opponent's name, the computer's level).</summary>
        public static (Profile profile, Dictionary<string, bool> puzzles) FromCloud(Dictionary<string, object> save, Profile current, bool newAccount = false)
        {
            current ??= new Profile();
            var s = Json.Obj(save, "profile");
            var src = Json.Obj(save, "progress");
            int civ = CivIndex(Json.Str(s, "civ"));
            var p = new Profile
            {
                version = current.version,
                progressVersion = 1,
                onboarded = Json.Bool(s, "onboarded"),   // a reset profile keeps its name but is made anew
                username = Json.Str(s, "username") ?? "",
                civ = civ,
                avatar = Math.Clamp(Json.Int(s, "avatar"), 0, 4),
                menuThemeId = Json.Str(s, "menuThemeId") ?? Looks.DefaultTheme,
                createdAt = Json.Str(s, "createdAt") ?? current.createdAt,
                rankCiv = civ,
            };
            var look = Json.Obj(s, "look");
            p.look = new Look { board = Json.Str(look, "board") ?? Looks.Classic, hall = Json.Str(look, "hall") ?? Looks.Classic, pieces = Json.Str(look, "pieces") ?? Looks.DefaultPieceSet };
            var ranks = Json.Obj(s, "ranks");
            p.ranks = new List<CivRank>();
            for (int i = 0; i < 4; i++)
            {
                var r = Json.Obj(ranks, CivKey(i));
                p.ranks.Add(new CivRank { titleId = Json.Str(r, "titleId") ?? "recruit", frameId = Json.Str(r, "frameId") ?? "iron", chosen = Json.Bool(r, "chosen") });
            }
            p.titleId = p.ranks[civ].titleId;
            p.frameId = p.ranks[civ].frameId;

            var stats = Json.Obj(save, "stats");
            p.matches = Json.Int(stats, "matches"); p.victories = Json.Int(stats, "victories"); p.defeats = Json.Int(stats, "defeats");
            p.draws = Json.Int(stats, "draws"); p.checkmates = Json.Int(stats, "checkmates");

            var mine = new Dictionary<string, MatchRecord>();
            foreach (var h in current.history ?? new List<MatchRecord>())
            {
                var key = RecordAt(h) + "|" + (h.mode == "friend" ? "ranked" : h.mode);
                if (!mine.ContainsKey(key)) mine[key] = h;
            }
            p.history = new List<MatchRecord>();
            foreach (var o in Json.Arr(save, "history") ?? new List<object>())
            {
                var at = Json.Str(o, "at");
                var mode = Json.Str(o, "mode") ?? "single";
                if (string.IsNullOrEmpty(at)) continue;
                mine.TryGetValue(at + "|" + mode, out var local);
                var rec = new MatchRecord
                {
                    at = at,
                    mode = local?.mode ?? mode,
                    opponentName = local?.opponentName ?? "",
                    difficulty = local?.difficulty ?? 0,
                    civ = CivIndex(Json.Str(o, "civ")),
                    opponentCiv = CivIndex(Json.Str(o, "opponentCiv")),
                    color = Json.Str(o, "color") == "b" ? (int)Side.Black : (int)Side.White,
                    outcome = Json.Str(o, "outcome") ?? "draw",
                    reason = Json.Str(o, "reason") ?? "",
                    moves = Json.Int(o, "moves"),
                    points = Json.Int(o, "points"),
                    date = DateTime.TryParse(at, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var utc)
                        ? utc.ToLocalTime().ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture) : "",
                };
                p.history.Add(rec);
            }

            var pts = Json.Obj(src, "points");
            var pr = new Progress
            {
                tutorial = Json.Int(pts, "tutorial"),
                single = Json.Int(pts, "single"),
                vs = Json.Int(pts, "vs"),
            };
            foreach (var a in Json.Arr(src, "awards") ?? new List<object>())
                pr.awards.Add(new Award { achievementId = Json.Str(a, "achievementId"), tier = Json.Int(a, "tier"), points = Json.Int(a, "points"), at = Json.Str(a, "at") ?? "" });
            foreach (var kv in Json.Obj(src, "counters") ?? new Dictionary<string, object>())
                if (kv.Value is double n) pr.counters.Add(new Counter { key = kv.Key, value = (int)n });
            foreach (var kv in Json.Obj(src, "sets") ?? new Dictionary<string, object>())
                if (kv.Value is List<object> list) pr.sets.Add(new NamedSet { key = kv.Key, values = list.OfType<string>().ToList() });
            foreach (var kv in Json.Obj(src, "lessons") ?? new Dictionary<string, object>())
                if (kv.Value is double n) pr.lessons.Add(new Counter { key = kv.Key, value = (int)n });
            pr.processed = (Json.Arr(src, "processed") ?? new List<object>()).OfType<string>().ToList();
            pr.unlocksSeen = (Json.Arr(src, "unlocksSeen") ?? new List<object>()).OfType<string>().ToList();
            // another account: the server sends its own rating on the next connect
            var keep = current.progress ?? new Progress();
            pr.hasRating = !newAccount && keep.hasRating;
            pr.rating = pr.hasRating ? (keep.rating ?? new RatingMirror()).Clone() : new RatingMirror();
            p.progress = pr;
            p.ratingPending = !pr.hasRating;
            p.Normalize();

            var puzzles = new Dictionary<string, bool>();
            foreach (var kv in Json.Obj(Json.Obj(save, "puzzles"), "solved") ?? new Dictionary<string, object>())
                if (kv.Value is bool b) puzzles[kv.Key] = b;
            return (p, puzzles);
        }

        /// <summary>Whether two saves say the same (their updatedAt aside).</summary>
        public static bool SameContent(Dictionary<string, object> a, Dictionary<string, object> b)
        {
            string text(Dictionary<string, object> d) => Json.Write(Canon(d.Where(kv => kv.Key != "updatedAt").ToDictionary(kv => kv.Key, kv => kv.Value)));
            return text(a) == text(b);
        }

        /// <summary>The same value with object keys in a fixed order and whole numbers as such (for comparing).</summary>
        public static object Canon(object v)
        {
            switch (v)
            {
                case IDictionary<string, object> d:
                    var o = new SortedDictionary<string, object>(StringComparer.Ordinal);
                    foreach (var kv in d) o[kv.Key] = Canon(kv.Value);
                    return o.ToDictionary(kv => kv.Key, kv => kv.Value);
                case string _: return v;
                case System.Collections.IEnumerable list: return list.Cast<object>().Select(Canon).ToList();
                case int n: return (double)n;
                case long n: return (double)n;
                default: return v;
            }
        }
    }
}
