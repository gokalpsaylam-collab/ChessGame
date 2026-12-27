// Persistence (profile + settings as JSON in PlayerPrefs) and the sound player.
using System.Collections.Concurrent;
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public static class Store
    {
        const string ProfileKey = "chess-civilizations.profile.v1";
        const string SettingsKey = "chess-civilizations.settings.v1";

        public static Profile Profile { get; private set; }
        public static Settings Settings { get; private set; }

        public static void Load()
        {
            Profile = Read<Profile>(ProfileKey) ?? new Profile();
            Profile.Normalize();
            Settings = Read<Settings>(SettingsKey);
            if (Settings == null)
            {
                // saved at once: the next launch must not take the player for one from before (FirstLanguage)
                Settings = new Settings { language = Settings.FirstLanguage(Profile.onboarded, Application.systemLanguage == SystemLanguage.Turkish) };
                SaveSettings();
            }
            // online play always uses the game's own server (the address is no longer a setting; an old save may hold
            // another address or an empty one, which turned online play off)
            Settings.onlineServer = Settings.DefaultServer;
        }

        static T Read<T>(string key) where T : class
        {
            if (!PlayerPrefs.HasKey(key)) return null;
            try { return JsonUtility.FromJson<T>(PlayerPrefs.GetString(key)); }
            catch { return null; }
        }

        /// <summary>The profile or the solved puzzles were saved (CloudSync sends them a little later).</summary>
        public static event System.Action Changed;

        public static void SaveProfile()
        {
            Profile.Normalize();
            PlayerPrefs.SetString(ProfileKey, JsonUtility.ToJson(Profile));
            PlayerPrefs.Save();
            Changed?.Invoke();
        }

        /// <summary>Puts another profile and its solved puzzles in place (signing in or out; no Changed event).</summary>
        public static void Replace(Profile p, Dictionary<string, bool> puzzles)
        {
            Profile = p ?? new Profile();
            Profile.Normalize();
            PlayerPrefs.SetString(ProfileKey, JsonUtility.ToJson(Profile));
            WritePuzzles(puzzles ?? new Dictionary<string, bool>());
            PlayerPrefs.Save();
        }

        public static string ProfileJson() { Profile.Normalize(); return JsonUtility.ToJson(Profile); }
        public static Profile ProfileFromJson(string json)
        {
            try { var p = JsonUtility.FromJson<Profile>(json); p?.Normalize(); return p; } catch { return null; }
        }

        public static void SaveSettings()
        {
            PlayerPrefs.SetString(SettingsKey, JsonUtility.ToJson(Settings));
            PlayerPrefs.Save();
        }

        // ───────── the computer's level and clock, and an unfinished local game ─────────
        const string AiSetupKey = "chess-civilizations.aiSetup.v1", SavedGameKey = "chess-civilizations.savedGame.v1";

        /// <summary>The last chosen level and clock against the computer.</summary>
        public static (int level, int clock) AiSetup()
        {
            int lv = PlayerPrefs.GetInt(AiSetupKey + ".level", AiLevels.Default), ck = PlayerPrefs.GetInt(AiSetupKey + ".clock", 0);
            return (AiLevels.Clamp(lv), ck >= 0 && ck < Boot.Clocks.Length ? ck : 0);
        }

        public static void SaveAiSetup(int level, int clock)
        {
            PlayerPrefs.SetInt(AiSetupKey + ".level", AiLevels.Clamp(level));
            PlayerPrefs.SetInt(AiSetupKey + ".clock", clock);
            PlayerPrefs.Save();
        }

        // ───────── solved puzzles (local only: puzzles give no points) ─────────
        const string PuzzleKey = "chess-civilizations.puzzles.v1";

        /// <summary>Solved puzzle id → solved with no wrong move (stored as "id:1,id:0").</summary>
        public static Dictionary<string, bool> SolvedPuzzles()
        {
            var d = new Dictionary<string, bool>();
            foreach (var part in PlayerPrefs.GetString(PuzzleKey, "").Split(','))
            {
                int c = part.LastIndexOf(':');
                if (c > 0) d[part.Substring(0, c)] = part.Substring(c + 1) == "1";
            }
            return d;
        }

        /// <summary>Records a solve; a clean solve is never downgraded by a later one with misses.</summary>
        public static void SolvePuzzle(string id, bool clean)
        {
            var d = SolvedPuzzles();
            d[id] = (d.TryGetValue(id, out bool was) && was) || clean;
            WritePuzzles(d);
            PlayerPrefs.Save();
            Changed?.Invoke();
        }

        static void WritePuzzles(Dictionary<string, bool> d)
        {
            var parts = new List<string>();
            foreach (var kv in d) parts.Add(kv.Key + ":" + (kv.Value ? "1" : "0"));
            PlayerPrefs.SetString(PuzzleKey, string.Join(",", parts));
        }

        /// <summary>The unfinished game, or null (a record that does not make sense is let go).</summary>
        public static SavedGame LoadGame()
        {
            var g = Read<SavedGame>(SavedGameKey);
            if (g != null && g.Valid(Boot.Clocks.Length)) return g;
            if (g != null) ClearGame();
            return null;
        }

        public static void SaveGame(SavedGame g)
        {
            g.savedAt = System.DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            PlayerPrefs.SetString(SavedGameKey, JsonUtility.ToJson(g));
            PlayerPrefs.Save();
        }

        public static void ClearGame()
        {
            if (!PlayerPrefs.HasKey(SavedGameKey)) return;
            PlayerPrefs.DeleteKey(SavedGameKey);
            PlayerPrefs.Save();
        }

        /// <summary>Erases the profile; an account keeps its civilization, a guest chooses again (see CloudSync.ResetProfile).</summary>
        public static void ResetProfile(bool keepIdentity)
        {
            var (civ, name) = (Profile.civ, Profile.username);
            Profile = new Profile();
            if (keepIdentity) { Profile.civ = civ; Profile.username = name; }
            PlayerPrefs.DeleteKey(ProfileKey);
            PlayerPrefs.Save();
        }
    }

    /// <summary>Plays the synthesized sound packs (rendered once per pack into AudioClips).</summary>
    public class Sfx : MonoBehaviour
    {
        static Sfx instance;
        AudioSource source;
        readonly Dictionary<(SoundPack, SoundName), AudioClip[]> clips = new Dictionary<(SoundPack, SoundName), AudioClip[]>();
        readonly Dictionary<SoundName, int> last = new Dictionary<SoundName, int>();

        public static void Init(GameObject host)
        {
            instance = host.AddComponent<Sfx>();
            instance.source = host.AddComponent<AudioSource>();
            instance.source.playOnAwake = false;
        }

        static int Rate => AudioSettings.outputSampleRate > 0 ? AudioSettings.outputSampleRate : 44100;
        static readonly ConcurrentDictionary<(SoundPack, SoundName), List<float[]>> rendered = new ConcurrentDictionary<(SoundPack, SoundName), List<float[]>>();
        SoundPack? warmed;

        /// <summary>Renders the chosen pack's sounds on another thread, so that the first tap or move does not wait for them.</summary>
        public static void Warm()
        {
            if (instance == null || Application.platform == RuntimePlatform.WebGLPlayer) return;   // no threads in the browser
            var pack = (SoundPack)Store.Settings.soundPack;
            if (instance.warmed == pack) return;
            instance.warmed = pack;
            int sr = Rate;
            System.Threading.Tasks.Task.Run(() =>
            {
                foreach (SoundName n in System.Enum.GetValues(typeof(SoundName))) rendered[(pack, n)] = SoundSynth.Render(pack, n, sr);
            });
        }

        AudioClip[] Get(SoundPack pack, SoundName name)
        {
            if (clips.TryGetValue((pack, name), out var c)) return c;
            int sr = Rate;
            if (!rendered.TryRemove((pack, name), out var data)) data = SoundSynth.Render(pack, name, sr);
            c = new AudioClip[data.Count];
            for (int i = 0; i < data.Count; i++)
            {
                c[i] = AudioClip.Create($"{pack}-{name}-{i}", data[i].Length, 1, sr, false);
                c[i].SetData(data[i], 0);
            }
            clips[(pack, name)] = c;
            return c;
        }

        public static void Play(SoundName name) => Play(name, (SoundPack)Store.Settings.soundPack);

        public static void Play(SoundName name, SoundPack pack)
        {
            if (instance == null || Store.Settings == null) return;
            float vol = Store.Settings.EffectsVolume;
            if (vol <= 0) return;
            var variants = instance.Get(pack, name);
            int i = Random.Range(0, variants.Length);
            if (variants.Length > 1 && instance.last.TryGetValue(name, out int prev) && prev == i) i = (i + 1) % variants.Length;
            instance.last[name] = i;
            bool musical = SoundSynth.IsMusical(name);
            instance.source.pitch = musical ? 1f : 1f + Random.Range(-0.025f, 0.025f);
            instance.source.PlayOneShot(variants[i], vol * (musical ? 0.7f : Random.Range(0.85f, 1f)));
        }

        /// <summary>Short demo of a pack: move, opponent move, capture, check.</summary>
        public static void Preview(SoundPack pack)
        {
            if (instance == null) return;
            instance.StopAllCoroutines();
            instance.StartCoroutine(instance.PreviewRoutine(pack));
        }

        System.Collections.IEnumerator PreviewRoutine(SoundPack pack)
        {
            Play(SoundName.Move, pack); yield return new WaitForSeconds(0.38f);
            Play(SoundName.MoveOpponent, pack); yield return new WaitForSeconds(0.38f);
            Play(SoundName.Capture, pack); yield return new WaitForSeconds(0.42f);
            Play(SoundName.Check, pack);
        }
    }
}
