// Main menu music (Settings: soundOn, menuMusic, musicVolume). The chosen track loops on the main menu and on the
// Settings screen (so a new pick is heard at once); on every other screen it fades out and pauses, and picks up
// where it stopped when the menu comes back. A new track crossfades in. Silent while the opening film plays.
// A civilization's own tracks play only for its players, from the level that opens them (MenuMusic.Resolve).
// The clips live in Resources/Music (streamed from disk on phones, see Editor/ProjectSetup.cs MusicImporter).
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public class Music : MonoBehaviour
    {
        /// <summary>The menu music sits under the effects: the volume slider's top is this loud.</summary>
        const float Level = 0.7f;
        /// <summary>Fade speed, full volume per second (about 1.5 s in, 0.8 s out).</summary>
        const float FadeIn = 0.45f, FadeOut = 0.9f;

        static Music instance;
        AudioSource current, previous;
        string currentKey;
        bool wanted;
        ResourceRequest loading;
        string loadingKey;

        public static void Init(GameObject host)
        {
            instance = host.AddComponent<Music>();
            instance.current = instance.NewSource();
            instance.previous = instance.NewSource();
        }

        AudioSource NewSource()
        {
            var s = gameObject.AddComponent<AudioSource>();
            s.playOnAwake = false;
            s.loop = true;
            s.volume = 0;
            s.priority = 0;   // never cut for an effect
            return s;
        }

        /// <summary>Called on every screen change: the music plays on the main menu and on Settings.</summary>
        public static void Follow(ScreenId id)
        {
            if (instance == null) return;
            instance.wanted = id == ScreenId.Menu || id == ScreenId.Settings;
            if (instance.wanted) instance.Want(Chosen);
        }

        /// <summary>After a settings change (track, volume, sound on/off): the next frames follow it.</summary>
        public static void Refresh()
        {
            if (instance != null && instance.wanted) instance.Want(Chosen);
        }

        /// <summary>The track that plays: the saved pick while the player's civilization and level allow it, else the default.</summary>
        static string Chosen => MenuMusic.Resolve(Store.Settings.menuMusic, Store.Profile.Civ, Store.Profile.Level);

        float Target => wanted && !Intro.Playing && Store.Settings != null && Store.Settings.soundOn
            ? Mathf.Clamp01(Store.Settings.musicVolume) * Level : 0;

        void Want(string key)
        {
            if (!Store.Settings.soundOn) return;   // nothing loads while the sound is off
            if (key == currentKey || key == loadingKey) return;
            loadingKey = key;
            loading = Resources.LoadAsync<AudioClip>("Music/" + key);
        }

        void Update()
        {
            if (loading != null && loading.isDone)
            {
                var clip = loading.asset as AudioClip;
                string key = loadingKey;
                loading = null; loadingKey = null;
                if (clip != null && key == Chosen) Swap(clip, key);
                else if (clip != null && clip != current.clip) Resources.UnloadAsset(clip);
                if (wanted && Store.Settings.soundOn) Want(Chosen);   // the pick changed while it loaded
            }

            float dt = Time.unscaledDeltaTime, target = Target;
            if (current.clip != null)
            {
                float v = current.volume;
                current.volume = v < target ? Mathf.Min(target, v + FadeIn * dt) : Mathf.Max(target, v - FadeOut * dt);
                if (current.volume <= 0.0001f && target <= 0) { if (current.isPlaying) current.Pause(); }
                else if (!current.isPlaying && loading == null) current.UnPause();
            }
            if (previous.clip != null)
            {
                previous.volume = Mathf.Max(0, previous.volume - FadeOut * dt);
                if (previous.volume <= 0)
                {
                    var old = previous.clip;
                    previous.Stop();
                    previous.clip = null;
                    if (old != current.clip) Resources.UnloadAsset(old);
                }
            }
        }

        /// <summary>The new track starts from silence while the old one fades out on the other source.</summary>
        void Swap(AudioClip clip, string key)
        {
            if (previous.clip != null) { var gone = previous.clip; previous.Stop(); previous.clip = null; Resources.UnloadAsset(gone); }
            (previous, current) = (current, previous);
            current.clip = clip;
            current.volume = 0;
            current.time = 0;
            current.Play();
            currentKey = key;
        }
    }
}
