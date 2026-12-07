// Interface language (English by default, Turkish). Every text the game shows is written in English in the
// code and passed through T(); the Turkish table (Strings.Tr) maps that English text to Turkish, so a
// missing entry simply stays English. Same languages and wording as the web game's src/i18n.
using System.Collections.Generic;
using System.Globalization;

namespace ChessCiv.Core
{
    public static class Lang
    {
        /// <summary>True while the interface is in Turkish.</summary>
        public static bool Tr { get; private set; }
        public static string Code => Tr ? "tr" : "en";
        static readonly CultureInfo Turkish = new CultureInfo("tr-TR");

        public static void Set(string code) => Tr = code == "tr";

        /// <summary>The text in the interface language.</summary>
        public static string T(string en) => Tr && en != null && Strings.Tr.TryGetValue(en, out var t) ? t : en;

        /// <summary>T() with {0}, {1} … placeholders filled in.</summary>
        public static string F(string en, params object[] args) => string.Format(T(en), args);

        /// <summary>Upper case in the interface language (Turkish: i → İ, ı → I).</summary>
        public static string Upper(string s) => s == null ? "" : Tr ? s.ToUpper(Turkish) : s.ToUpperInvariant();

        /// <summary>Texts with a Turkish entry (for the completeness test).</summary>
        public static IEnumerable<string> Known => Strings.Tr.Keys;
    }
}
