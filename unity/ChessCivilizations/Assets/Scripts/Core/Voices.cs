// Check calls (web: src/audio/voice.ts) – when a side gives check, its army says "Check!" in the language
// of its civilization, and only that: no taunts or extra words. Against the computer both sides call it.
//   Turkish → Turkish "Şah!"      Japan → Japanese "王手！" (Ōte!)
//   Rome  → Italian "Scacco!"     Egypt → Arabic "كش ملك!" (Kish malik!)
//   (no living voice speaks Latin, and Latin has no word for check: Rome uses Italian)
// The device's own speech voices say it (App/Speech.cs); a voice of another language is never used,
// it would mangle the word – without one the call is shown as a caption only.
namespace ChessCiv.Core
{
    public sealed class CivVoice
    {
        /// <summary>BCP-47 language tags to look for, best first.</summary>
        public string[] Langs;
        /// <summary>The language's name in the language itself.</summary>
        public string Language;
        public float Pitch, Rate;
        /// <summary>The one call: "Check!" in the civilization's language.</summary>
        public string Text;
        /// <summary>How the word is read, for the caption when the script is not Latin (else null).</summary>
        public string Reading;
        /// <summary>The script needs shaping or right-to-left layout that Unity's UI Text cannot do: the caption shows the reading.</summary>
        public bool CaptionReading;
    }

    public static class Voices
    {
        public static CivVoice Of(Civ civ) => civ switch
        {
            Civ.Turkish => new CivVoice { Langs = new[] { "tr-TR", "tr" }, Language = "Türkçe", Pitch = 0.8f, Rate = 0.95f, Text = "Şah!" },
            Civ.Japanese => new CivVoice { Langs = new[] { "ja-JP", "ja" }, Language = "日本語", Pitch = 0.85f, Rate = 1f, Text = "王手！", Reading = "Ōte!" },
            Civ.Roman => new CivVoice { Langs = new[] { "it-IT", "it" }, Language = "Italiano", Pitch = 0.75f, Rate = 0.9f, Text = "Scacco!" },
            _ => new CivVoice { Langs = new[] { "ar-EG", "ar-SA", "ar" }, Language = "العربية", Pitch = 0.8f, Rate = 0.9f, Text = "كش ملك!", Reading = "Kish malik!", CaptionReading = true },
        };

        /// <summary>Whether a voice's language tag (e.g. "tr_TR", "it-IT", "ja") serves the civilization: the exact
        /// tag first, a bare language tag ("ar") also takes any region of that language.</summary>
        public static bool Matches(Civ civ, string voiceLang)
        {
            if (string.IsNullOrEmpty(voiceLang)) return false;
            var v = voiceLang.Replace('_', '-').ToLowerInvariant();
            foreach (var tag in Of(civ).Langs)
            {
                var t = tag.ToLowerInvariant();
                if (v == t) return true;
                if (t.Length == 2 && (v == t || v.StartsWith(t + "-"))) return true;
            }
            return false;
        }
    }
}
