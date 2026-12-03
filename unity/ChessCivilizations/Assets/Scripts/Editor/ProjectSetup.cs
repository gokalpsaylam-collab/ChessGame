// Editor-only setup so the project works right after opening it in Unity Hub:
//  * every image under Assets/Resources/Art is imported as a Sprite (no mipmaps, full quality);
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
        }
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
