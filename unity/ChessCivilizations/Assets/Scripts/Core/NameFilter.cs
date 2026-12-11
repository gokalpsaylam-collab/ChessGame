// The language filter for player names (web: src/moderation/nameFilter.ts, the same rules; the lists
// come from there as Core/NameFilterData.cs, made by scripts/gen-unity-data.ts). The profile forms
// refuse a name it flags; the server never stores one and shows older stored ones as "Guest".
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace ChessCiv.Core
{
    public enum NameProblem { None, Offensive, Reserved }

    public static partial class NameFilter
    {
        /// <summary>Lower case, Turkish and accented letters to plain a–z, look-alikes (0 → o, @ → a …) to letters; every other sign a space.</summary>
        public static string Normalize(string s)
        {
            var sb = new StringBuilder();
            foreach (char raw in (s ?? "").Replace('İ', 'i').Replace('I', 'i').ToLowerInvariant().Normalize(NormalizationForm.FormKD))
            {
                if (CharUnicodeInfo.GetUnicodeCategory(raw) == UnicodeCategory.NonSpacingMark) continue;   // é → e
                char c = LookAlike.TryGetValue(raw, out var m) ? m : raw;
                sb.Append(c >= 'a' && c <= 'z' ? c : ' ');
            }
            return sb.ToString();
        }

        /// <summary>The words of a name; single letters in a row are read together ("s i k" → "sik").</summary>
        public static List<string> ReadWords(string name)
        {
            var words = new List<string>();
            string run = "";
            foreach (var p in Normalize(name).Split(new[] { ' ' }, System.StringSplitOptions.RemoveEmptyEntries))
            {
                if (p.Length == 1) { run += p; continue; }
                if (run.Length > 0) words.Add(run);
                run = "";
                words.Add(p);
            }
            if (run.Length > 0) words.Add(run);
            return words;
        }

        static readonly Regex RunsToOne = new Regex(@"([a-z])\1+"), RunsToTwo = new Regex(@"([a-z])\1{2,}");
        static IEnumerable<string> Forms(string w) => new[] { w, RunsToTwo.Replace(w, "$1$1"), RunsToOne.Replace(w, "$1") };

        /// <summary>Why a name may not be used (None when it is fine): each word and the name written together, as written,
        /// with long runs of a letter cut to two and with every run cut to one.</summary>
        public static NameProblem Check(string name)
        {
            var words = ReadWords(name);
            if (words.Count == 0) return NameProblem.None;
            var joined = Forms(string.Concat(words)).ToList();
            var each = words.SelectMany(Forms).ToList();
            if (each.Any(Words.Contains) || joined.Any(Words.Contains)) return NameProblem.Offensive;
            if (joined.Any(j => Stems.Any(j.Contains))) return NameProblem.Offensive;
            if (each.Any(Reserved.Contains) || joined.Any(Reserved.Contains)) return NameProblem.Reserved;
            return NameProblem.None;
        }

        /// <summary>The name to show for a player: a flagged name becomes the fallback.</summary>
        public static string Public(string name, string fallback) => Check(name) == NameProblem.None ? name : fallback;
    }
}
