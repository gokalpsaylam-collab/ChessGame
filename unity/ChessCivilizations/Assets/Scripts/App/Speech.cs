// Says the check call with the device's own speech voices (web: speechSynthesis in src/audio/voice.ts):
//   Android  TextToSpeech (android.speech.tts), through JNI
//   iOS      AVSpeechSynthesizer (Plugins/iOS/CCSpeech.mm)
//   WebGL    the browser's speechSynthesis (Plugins/WebGL/CCSpeech.jslib)
//   macOS    the system's `say` voices      Windows  System.Speech (SAPI) through PowerShell
//   Linux    espeak-ng / espeak, when installed
// Only a voice of the civilization's language is used; without one Say returns false and the call is a caption only.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading.Tasks;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public static class Speech
    {
        /// <summary>Says the civilization's check call at the given volume (0–1); false when the device has no voice for its language.</summary>
        public static bool Say(Civ civ, float volume)
        {
            if (volume <= 0) return false;
            var v = Voices.Of(civ);
            try
            {
#if UNITY_ANDROID && !UNITY_EDITOR
                return AndroidTts.Say(civ, v, volume);
#elif UNITY_IOS && !UNITY_EDITOR
                return CC_Speak(v.Text, string.Join(",", v.Langs), v.Pitch, v.Rate, volume) != 0;
#elif UNITY_WEBGL && !UNITY_EDITOR
                return CC_Speak(v.Text, string.Join(",", v.Langs), v.Pitch, v.Rate, volume) != 0;
#else
                return Desktop.Say(civ, v, volume);
#endif
            }
            catch (Exception e) { UnityEngine.Debug.LogWarning("[Speech] " + e.Message); return false; }
        }

        /// <summary>Asks the platform for its voice list early, so the first check is not late (web: getVoices on load).</summary>
        public static void Warm()
        {
            try
            {
#if UNITY_ANDROID && !UNITY_EDITOR
                AndroidTts.Init();
#elif (UNITY_IOS || UNITY_WEBGL) && !UNITY_EDITOR
                CC_SpeechWarm();
#else
                Desktop.Warm();
#endif
            }
            catch { }
        }

#if (UNITY_IOS || UNITY_WEBGL) && !UNITY_EDITOR
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern int CC_Speak(string text, string langs, float pitch, float rate, float volume);
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern void CC_SpeechWarm();
#endif

#if UNITY_ANDROID && !UNITY_EDITOR
        /// <summary>android.speech.tts.TextToSpeech: started once; a language without installed voice data is not used.</summary>
        static class AndroidTts
        {
            static AndroidJavaObject tts;
            static bool ready;

            class InitListener : AndroidJavaProxy
            {
                public InitListener() : base("android.speech.tts.TextToSpeech$OnInitListener") { }
                public void onInit(int status) => ready = status == 0;   // TextToSpeech.SUCCESS
            }

            public static void Init()
            {
                if (tts != null) return;
                using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                var activity = player.GetStatic<AndroidJavaObject>("currentActivity");
                tts = new AndroidJavaObject("android.speech.tts.TextToSpeech", activity, new InitListener());
            }

            public static bool Say(Civ civ, CivVoice v, float volume)
            {
                Init();
                if (!ready) return false;
                foreach (var tag in v.Langs)
                {
                    using var locale = new AndroidJavaObject("java.util.Locale", tag.Split('-')[0], tag.Contains("-") ? tag.Split('-')[1] : "");
                    // LANG_AVAILABLE (0), LANG_COUNTRY_AVAILABLE (1), LANG_COUNTRY_VAR_AVAILABLE (2); below 0 = missing or not supported
                    if (tts.Call<int>("isLanguageAvailable", locale) < 0) continue;
                    if (tts.Call<int>("setLanguage", locale) < 0) continue;
                    tts.Call<int>("setPitch", v.Pitch);
                    tts.Call<int>("setSpeechRate", v.Rate);
                    using var bundle = new AndroidJavaObject("android.os.Bundle");
                    bundle.Call("putFloat", "volume", Mathf.Min(1, volume * 1.1f));   // TextToSpeech.Engine.KEY_PARAM_VOLUME
                    using var text = new AndroidJavaObject("java.lang.String", v.Text);
                    tts.Call<int>("speak", text, 0, bundle, "check");   // QUEUE_FLUSH
                    return true;
                }
                return false;
            }
        }
#endif

        /// <summary>Desktop players and the editor: the system's own voices, spoken by a short-lived process.</summary>
        static class Desktop
        {
            // voice name per civilization (null = none of its language); filled once in the background
            static Dictionary<Civ, string> voices;
            static Task listing;
            static Process speaking;

            static bool Mac => Application.platform == RuntimePlatform.OSXPlayer || Application.platform == RuntimePlatform.OSXEditor;
            static bool Windows => Application.platform == RuntimePlatform.WindowsPlayer || Application.platform == RuntimePlatform.WindowsEditor;
            static bool Linux => Application.platform == RuntimePlatform.LinuxPlayer || Application.platform == RuntimePlatform.LinuxEditor;

            public static void Warm()
            {
                if (listing != null || !(Mac || Windows || Linux)) return;
                bool mac = Mac, win = Windows;
                listing = Task.Run(() => voices = mac ? MacVoices() : win ? WindowsVoices() : LinuxVoices());
            }

            public static bool Say(Civ civ, CivVoice v, float volume)
            {
                Warm();
                if (voices == null || !voices.TryGetValue(civ, out var name) || name == null) return false;
                try { if (speaking != null && !speaking.HasExited) speaking.Kill(); } catch { }
                if (Mac) speaking = Run("say", $"-v \"{name}\" -r {Mathf.RoundToInt(175 * v.Rate)} \"[[volm {Mathf.Min(1, volume * 1.1f):0.00}]] {v.Text}\"");
                else if (Windows)
                {
                    var script = "Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; " +
                                 $"$s.SelectVoice('{name.Replace("'", "''")}'); $s.Volume = {Mathf.RoundToInt(100 * Mathf.Min(1, volume * 1.1f))}; " +
                                 $"$s.Rate = {Mathf.RoundToInt((v.Rate - 1) * 10)}; $s.Speak('{v.Text.Replace("'", "''")}')";
                    speaking = Run("powershell", "-NoProfile -NonInteractive -EncodedCommand " + Convert.ToBase64String(System.Text.Encoding.Unicode.GetBytes(script)));
                }
                else speaking = Run(name.StartsWith("espeak-ng:") ? "espeak-ng" : "espeak",
                    $"-v {name.Substring(name.IndexOf(':') + 1)} -a {Mathf.RoundToInt(200 * Mathf.Min(1, volume * 1.1f))} -p {Mathf.RoundToInt(50 * v.Pitch)} -s {Mathf.RoundToInt(170 * v.Rate)} \"{v.Text}\"");
                return speaking != null;
            }

            static Process Run(string file, string args, bool read = false)
            {
                try
                {
                    var p = new Process { StartInfo = new ProcessStartInfo(file, args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = read, StandardOutputEncoding = read ? System.Text.Encoding.UTF8 : null } };
                    return p.Start() ? p : null;
                }
                catch { return null; }
            }

            static string Output(string file, string args)
            {
                using var p = Run(file, args, true);
                if (p == null) return "";
                var text = p.StandardOutput.ReadToEnd();
                p.WaitForExit(5000);
                return text;
            }

            /// <summary>The first installed voice of each civilization's language, best tag first (null = none).</summary>
            static Dictionary<Civ, string> Pick(List<(string name, string lang)> list)
            {
                var found = new Dictionary<Civ, string>();
                foreach (Civ civ in Enum.GetValues(typeof(Civ)))
                {
                    string best = null;
                    foreach (var tag in Voices.Of(civ).Langs)
                    {
                        foreach (var (name, lang) in list)
                        {
                            var l = lang.Replace('_', '-');
                            bool ok = tag.Length == 2 ? Voices.Matches(civ, l) && l.ToLowerInvariant().StartsWith(tag) : string.Equals(l, tag, StringComparison.OrdinalIgnoreCase);
                            if (ok) { best = name; break; }
                        }
                        if (best != null) break;
                    }
                    found[civ] = best;
                }
                return found;
            }

            // `say -v ?` lines: "Yelda               tr_TR    # Merhaba, benim adım Yelda."
            static Dictionary<Civ, string> MacVoices()
            {
                var list = new List<(string, string)>();
                foreach (var line in Output("say", "-v ?").Split('\n'))
                {
                    int hash = line.IndexOf('#');
                    var head = (hash >= 0 ? line.Substring(0, hash) : line).TrimEnd();
                    int sp = head.LastIndexOf(' ');
                    if (sp <= 0) continue;
                    list.Add((head.Substring(0, sp).Trim(), head.Substring(sp + 1)));
                }
                return Pick(list);
            }

            static Dictionary<Civ, string> WindowsVoices()
            {
                const string script = "Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | " +
                                      "Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Culture.Name + '|' + $_.VoiceInfo.Name }";
                var list = new List<(string, string)>();
                foreach (var line in Output("powershell", "-NoProfile -NonInteractive -EncodedCommand " + Convert.ToBase64String(System.Text.Encoding.Unicode.GetBytes(script))).Split('\n'))
                {
                    var parts = line.Trim().Split('|');
                    if (parts.Length == 2) list.Add((parts[1], parts[0]));
                }
                return Pick(list);
            }

            // espeak has a voice for every language here; the name carries which program to run
            static Dictionary<Civ, string> LinuxVoices()
            {
                string prog = Output("espeak-ng", "--version").Length > 0 ? "espeak-ng" : Output("espeak", "--version").Length > 0 ? "espeak" : null;
                var found = new Dictionary<Civ, string>();
                foreach (Civ civ in Enum.GetValues(typeof(Civ)))
                    found[civ] = prog == null ? null : prog + ":" + Voices.Of(civ).Langs[Voices.Of(civ).Langs.Length - 1];
                return found;
            }
        }
    }
}
