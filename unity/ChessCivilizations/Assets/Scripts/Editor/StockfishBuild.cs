// Editor-only: puts Stockfish into the builds that can run it (App/Engine.cs), without keeping GPL binaries in the project.
//   WebGL    copies the web game's WASM build (public/engine after `npm install`, or node_modules/stockfish/bin)
//            into StreamingAssets/Stockfish/web for the build, and removes it afterwards.
//   Android  if Plugins/Android/libs/arm64-v8a/libstockfish.so is there, makes Gradle extract native libraries
//            on install, so the binary is a real file the app may run (useLegacyPackaging / extractNativeLibs).
using System.IO;
using UnityEditor;
using UnityEditor.Android;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace ChessCiv.EditorTools
{
    public sealed class StockfishBuild : IPreprocessBuildWithReport, IPostprocessBuildWithReport, IPostGenerateGradleAndroidProject
    {
        public int callbackOrder => 0;
        static readonly string[] WebFiles = { "stockfish-19-lite-single.js", "stockfish-19-lite-single.wasm" };
        static string WebDest => Path.Combine(Application.streamingAssetsPath, "Stockfish", "web");
        const string AndroidBinary = "Assets/Plugins/Android/libs/arm64-v8a/libstockfish.so";

        static string RepoRoot => Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", ".."));

        public void OnPreprocessBuild(BuildReport report)
        {
            if (report.summary.platform != BuildTarget.WebGL) return;
            string from = null;
            foreach (var dir in new[] { Path.Combine(RepoRoot, "public", "engine"), Path.Combine(RepoRoot, "node_modules", "stockfish", "bin") })
                if (File.Exists(Path.Combine(dir, WebFiles[0])) && File.Exists(Path.Combine(dir, WebFiles[1]))) { from = dir; break; }
            if (from == null)
            {
                Debug.LogWarning("[Stockfish] WASM build not found (run `npm install` in the repository root); WebGL Training uses the built-in engine.");
                return;
            }
            Directory.CreateDirectory(WebDest);
            foreach (var f in WebFiles) File.Copy(Path.Combine(from, f), Path.Combine(WebDest, f), true);
            Debug.Log("[Stockfish] WASM build copied for WebGL from " + from);
        }

        public void OnPostprocessBuild(BuildReport report)
        {
            if (report.summary.platform != BuildTarget.WebGL || !Directory.Exists(WebDest)) return;
            Directory.Delete(WebDest, true);
            var meta = WebDest + ".meta";
            if (File.Exists(meta)) File.Delete(meta);
        }

        public void OnPostGenerateGradleAndroidProject(string path)
        {
            if (!File.Exists(AndroidBinary)) return;
            // path is the unityLibrary module; the app module is the launcher next to it
            foreach (var module in new[] { path, Path.Combine(path, "..", "launcher") })
            {
                var gradle = Path.Combine(module, "build.gradle");
                if (!File.Exists(gradle)) continue;
                var text = File.ReadAllText(gradle);
                if (text.Contains("useLegacyPackaging")) continue;
                File.AppendAllText(gradle, "\n// Stockfish (Editor/StockfishBuild.cs): extract native libraries so libstockfish.so can be run\n" +
                    "android { packagingOptions { jniLibs { useLegacyPackaging true } } }\n");
            }
            var manifest = Path.Combine(path, "src", "main", "AndroidManifest.xml");
            if (File.Exists(manifest))
            {
                var xml = File.ReadAllText(manifest);
                if (!xml.Contains("extractNativeLibs") && xml.Contains("<application"))
                    File.WriteAllText(manifest, xml.Replace("<application", "<application android:extractNativeLibs=\"true\""));
            }
        }
    }
}
