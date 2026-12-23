// Editor-only setup so the project works right after opening it in Unity Hub:
//  * every image under Assets/Resources/Art is imported as a Sprite (no mipmaps, full quality);
//  * the menu music under Assets/Resources/Music is streamed Vorbis;
//  * the game scene (Assets/Scenes/Main.unity, with the Boot object) is created once and
//    added to the build settings.
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace ChessCiv.EditorTools
{
    public class ArtImporter : AssetPostprocessor
    {
        void OnPreprocessTexture()
        {
            // the app icons: uncompressed, so the store icons Unity cuts from them keep their full quality
            if (assetPath.StartsWith("Assets/Branding/"))
            {
                var icon = (TextureImporter)assetImporter;
                icon.textureCompression = TextureImporterCompression.Uncompressed;
                icon.mipmapEnabled = false;
                icon.npotScale = TextureImporterNPOTScale.None;
                icon.maxTextureSize = 1024;
                return;
            }
            if (!assetPath.StartsWith("Assets/Resources/Art/")) return;
            var ti = (TextureImporter)assetImporter;
            ti.textureType = TextureImporterType.Sprite;
            ti.spriteImportMode = SpriteImportMode.Single;
            ti.mipmapEnabled = false;
            ti.alphaIsTransparency = true;
            ti.textureCompression = TextureImporterCompression.Uncompressed;
            ti.filterMode = FilterMode.Bilinear;
            ti.maxTextureSize = 2048;
            ti.npotScale = TextureImporterNPOTScale.None;

            // Phones and tablets: ASTC 6x6 (~3.6 bits per pixel instead of 32). Only the
            // full-screen halls and match backdrops keep 2048; everything else is ≤1024 already.
            bool large = assetPath.Contains("/Halls/") && !assetPath.Contains("-soft")
                      || assetPath.Contains("/Ui/match-backdrop-");
            foreach (var platform in new[] { "Android", "iPhone" })
            {
                var ps = ti.GetPlatformTextureSettings(platform);
                ps.overridden = true;
                ps.maxTextureSize = large ? 2048 : 1024;
                ps.format = TextureImporterFormat.ASTC_6x6;
                ps.textureCompression = TextureImporterCompression.Compressed;
                ps.compressionQuality = 50;
                ti.SetPlatformTextureSettings(ps);
            }
        }

        // Bump when the rules above change so Unity reimports the art.
        public override uint GetVersion() => 4;
    }

    /// <summary>The menu music (Assets/Resources/Music): stereo Vorbis, streamed from disk so a 3-minute track costs
    /// a small buffer in memory instead of tens of MB; loaded in the background.</summary>
    public class MusicImporter : AssetPostprocessor
    {
        void OnPreprocessAudio()
        {
            if (!assetPath.StartsWith("Assets/Resources/Music/")) return;
            var ai = (AudioImporter)assetImporter;
            ai.forceToMono = false;
            ai.loadInBackground = true;
            var ss = ai.defaultSampleSettings;
            ss.loadType = AudioClipLoadType.Streaming;
            ss.compressionFormat = AudioCompressionFormat.Vorbis;
            ss.quality = 0.6f;
            ss.sampleRateSetting = AudioSampleRateSetting.OverrideSampleRate;
            ss.sampleRateOverride = 44100;
            ai.defaultSampleSettings = ss;
        }

        public override uint GetVersion() => 1;
    }

    [InitializeOnLoad]
    public static class SceneSetup
    {
        const string ScenePath = "Assets/Scenes/Main.unity";

        static SceneSetup()
        {
            EditorApplication.delayCall += EnsureScene;
        }

        [MenuItem("Chess Civilizations/Create or Repair Main Scene")]
        public static void EnsureScene()
        {
            if (EditorApplication.isPlayingOrWillChangePlaymode) return;
            if (!File.Exists(ScenePath))
            {
                Directory.CreateDirectory("Assets/Scenes");
                var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
                var boot = new GameObject("Boot");
                boot.AddComponent<ChessCiv.App.Boot>();
                EditorSceneManager.SaveScene(scene, ScenePath);
                AssetDatabase.Refresh();
                Debug.Log("[Chess Civilizations] Created " + ScenePath + " – press Play to start.");
            }
            var scenes = EditorBuildSettings.scenes;
            bool listed = false;
            foreach (var s in scenes) if (s.path == ScenePath) listed = true;
            if (!listed)
            {
                var list = new System.Collections.Generic.List<EditorBuildSettingsScene>(scenes) { new EditorBuildSettingsScene(ScenePath, true) };
                EditorBuildSettings.scenes = list.ToArray();
            }
            if (SceneManager.GetActiveScene().path != ScenePath && string.IsNullOrEmpty(SceneManager.GetActiveScene().path))
                EditorSceneManager.OpenScene(ScenePath);
        }
    }
}
