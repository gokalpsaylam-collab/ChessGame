// Editor-only: builds the Android app bundle (AAB) for Google Play from the command line (CI):
//   Unity -batchmode -quit -projectPath unity/ChessCivilizations -buildTarget Android
//         -executeMethod ChessCiv.EditorTools.BuildAndroid.Bundle -customBuildPath <file.aab> -androidVersionCode <n>
// The same game as the iOS build: same scene, same Player Settings (MobileSetup). No store key is used here: the
// bundle leaves Unity with a throw-away debug signature, the workflow strips it and the owner signs it.
// Compiled only while Android is the active target: the iOS build image has no Android module.
#if UNITY_ANDROID
using System;
using System.IO;
using System.Xml;
using UnityEditor;
using UnityEditor.Android;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace ChessCiv.EditorTools
{
    public static class BuildAndroid
    {
        /// <summary>The version players see in Google Play (versionName), the same as on iOS.</summary>
        const string Version = "1.0";
        const string ScenePath = "Assets/Scenes/Main.unity";

        public static void Bundle()
        {
            string path = Path.ChangeExtension(Arg("-customBuildPath") ?? "Build/Chess-Android", ".aab");
            if (!int.TryParse(Arg("-androidVersionCode"), out int code) || code < 1) code = 1;

            SceneSetup.EnsureScene();
            MobileSetup.Apply();
            // "-androidArch x86_64": a copy that runs on the CI emulator without ARM translation; never for the store
            bool emulator = Arg("-androidArch") == "x86_64";
            if (emulator) PlayerSettings.Android.targetArchitectures = AndroidArchitecture.X86_64;
            Icons();
            PlayerSettings.bundleVersion = Version;
            PlayerSettings.Android.bundleVersionCode = code;
            PlayerSettings.Android.useCustomKeystore = false;
            EditorUserBuildSettings.buildAppBundle = true;
            AssetDatabase.SaveAssets();

            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { ScenePath },
                locationPathName = path,
                target = BuildTarget.Android,
                targetGroup = BuildTargetGroup.Android,
                options = BuildOptions.None,
                // the emulator copy can test itself (App/SelfTest.cs); the store bundle never holds that code
                extraScriptingDefines = emulator ? new[] { "CHESS_SELFTEST" } : null,
            });
            var s = report.summary;
            Debug.Log($"[BuildAndroid] {s.result}: {s.totalErrors} errors, {s.totalWarnings} warnings, {s.totalSize / (1024 * 1024)} MB, version code {code} → {path}");
            if (s.result != BuildResult.Succeeded)
            {
                if (Application.isBatchMode) EditorApplication.Exit(1);
                throw new Exception("Android build failed: " + s.result);
            }
        }

        /// <summary>Android cuts the icon to the phone maker's shape: the pawn on its own layer, inside the safe middle.</summary>
        static void Icons()
        {
            var back = AssetDatabase.LoadAssetAtPath<Texture2D>("Assets/Branding/android-icon-back.png");
            var front = AssetDatabase.LoadAssetAtPath<Texture2D>("Assets/Branding/android-icon-front.png");
            if (back == null || front == null) throw new Exception("Android icon layers are missing in Assets/Branding");
            var icons = PlayerSettings.GetPlatformIcons(NamedBuildTarget.Android, AndroidPlatformIconKind.Adaptive);
            foreach (var icon in icons) icon.SetTextures(back, front);
            PlayerSettings.SetPlatformIcons(NamedBuildTarget.Android, AndroidPlatformIconKind.Adaptive, icons);
        }

        static string Arg(string name)
        {
            var args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == name) return args[i + 1];
            return null;
        }
    }

    /// <summary>What Player Settings cannot say, written into the generated Gradle project.</summary>
    public class AndroidManifestSetup : IPostGenerateGradleAndroidProject
    {
        const string Ns = "http://schemas.android.com/apk/res/android";

        /// <summary>For Plugins/Android/CCStore.java. Google Play takes 8.x in new versions until 31 August 2027, then 9 or later.</summary>
        const string Billing = "com.android.billingclient:billing:8.3.0";

        public int callbackOrder => 0;

        /// <summary>The purchase library; its own manifest brings the BILLING permission.</summary>
        static void AddBilling(string library)
        {
            string gradle = Path.Combine(library, "build.gradle"), text = File.ReadAllText(gradle);
            if (!text.Contains(Billing)) File.AppendAllText(gradle, "\ndependencies {\n    implementation '" + Billing + "'\n}\n");
            string properties = Path.Combine(library, "..", "gradle.properties"), p = File.Exists(properties) ? File.ReadAllText(properties) : "";
            if (!p.Contains("android.useAndroidX")) File.AppendAllText(properties, "\nandroid.useAndroidX=true\n");
        }

        public void OnPostGenerateGradleAndroidProject(string path)
        {
            AddBilling(path);
            string file = Path.Combine(path, "src/main/AndroidManifest.xml");
            var doc = new XmlDocument();
            doc.Load(file);
            var app = (XmlElement)doc.SelectSingleNode("/manifest/application");
            // Android 16 stops sending the Back key to apps that target it unless they ask for it; the game
            // reads it as Escape (Boot.Update)
            app.SetAttribute("enableOnBackInvokedCallback", Ns, "false");

            // the last page of "Sign in with Google / Apple" offers chesscivilizations://signin to come back
            XmlElement main = null;
            foreach (XmlElement a in app.SelectNodes("activity"))
                foreach (XmlElement c in a.SelectNodes("intent-filter/category"))
                    if (c.GetAttribute("name", Ns) == "android.intent.category.LAUNCHER") main = a;
            if (main == null) throw new Exception("No launcher activity in " + file);
            var link = doc.CreateElement("intent-filter");
            Add(link, "action", "name", "android.intent.action.VIEW");
            Add(link, "category", "name", "android.intent.category.DEFAULT");
            Add(link, "category", "name", "android.intent.category.BROWSABLE");
            Add(link, "data", "scheme", "chesscivilizations");
            main.AppendChild(link);
            doc.Save(file);
        }

        static void Add(XmlElement to, string tag, string attribute, string value)
        {
            var e = to.OwnerDocument.CreateElement(tag);
            e.SetAttribute(attribute, Ns, value);
            to.AppendChild(e);
        }
    }
}
#endif
