// Editor-only: exports the iOS Xcode project from the command line (CI). Used by the TestFlight workflow:
//   Unity -batchmode -quit -projectPath unity/ChessCivilizations -buildTarget iOS
//         -executeMethod ChessCiv.EditorTools.BuildIOS.Export -customBuildPath <folder>
// It makes sure the scene and the mobile Player Settings are in place (in batch mode the editor's delayed
// setup does not run before the build), then builds. Signing happens later, in Xcode on the Mac runner.
using System;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace ChessCiv.EditorTools
{
    public static class BuildIOS
    {
        /// <summary>The marketing version shown in App Store Connect (CFBundleShortVersionString).</summary>
        const string Version = "1.0";
        const string ScenePath = "Assets/Scenes/Main.unity";

        public static void Export()
        {
            string path = Arg("-customBuildPath") ?? "Build/Chess-iOS";

            SceneSetup.EnsureScene();
            MobileSetup.Apply();
            PlayerSettings.bundleVersion = Version;
            PlayerSettings.iOS.buildNumber = "0";   // the workflow sets the build number
            PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.iOS, MobileSetup.BundleId);
            AssetDatabase.SaveAssets();

            var options = new BuildPlayerOptions
            {
                scenes = new[] { ScenePath },
                locationPathName = path,
                target = BuildTarget.iOS,
                targetGroup = BuildTargetGroup.iOS,
                options = BuildOptions.None,
            };
            var report = BuildPipeline.BuildPlayer(options);
            var s = report.summary;
            Debug.Log($"[BuildIOS] {s.result}: {s.totalErrors} errors, {s.totalWarnings} warnings, {s.totalSize / (1024 * 1024)} MB → {path}");
            if (s.result != BuildResult.Succeeded)
            {
                if (Application.isBatchMode) EditorApplication.Exit(1);
                throw new Exception("iOS export failed: " + s.result);
            }
        }

        static string Arg(string name)
        {
            var args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == name) return args[i + 1];
            return null;
        }
    }
}
