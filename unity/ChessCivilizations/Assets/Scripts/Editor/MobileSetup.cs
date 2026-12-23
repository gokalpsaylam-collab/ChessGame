// Editor-only: Player Settings for the iOS and Android builds.
// Runs once automatically (while the bundle id is still Unity's default) and again on demand from
// the menu "Chess Civilizations/Apply Mobile Player Settings".
// Change BundleId to your own reverse-domain id before publishing.
using UnityEditor;
using UnityEditor.Build;
using UnityEngine;

namespace ChessCiv.EditorTools
{
    [InitializeOnLoad]
    public static class MobileSetup
    {
        public const string BundleId = "com.chesscivilizations.game";
        const string IconPath = "Assets/Branding/app-icon.png";

        static MobileSetup()
        {
            EditorApplication.delayCall += () =>
            {
                var id = PlayerSettings.GetApplicationIdentifier(NamedBuildTarget.Android);
                if (string.IsNullOrEmpty(id) || id.StartsWith("com.DefaultCompany") || id.StartsWith("com.Company"))
                    Apply();
                // projects set up before the portrait phone layout: let the app turn phones upright
                else if (!PlayerSettings.allowedAutorotateToPortrait) { Orientation(); AssetDatabase.SaveAssets(); }
            };
        }

        [MenuItem("Chess Civilizations/Apply Mobile Player Settings")]
        public static void Apply()
        {
            PlayerSettings.companyName = "Chess Civilizations";
            PlayerSettings.productName = "Chess Civilizations";
            PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.Android, BundleId);
            PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.iOS, BundleId);
            if (string.IsNullOrEmpty(PlayerSettings.bundleVersion) || PlayerSettings.bundleVersion == "0.1")
                PlayerSettings.bundleVersion = "1.0.0";

            Orientation();

            // 64-bit IL2CPP is required by both stores.
            PlayerSettings.SetScriptingBackend(NamedBuildTarget.Android, ScriptingImplementation.IL2CPP);
            PlayerSettings.SetScriptingBackend(NamedBuildTarget.iOS, ScriptingImplementation.IL2CPP);
            PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            PlayerSettings.Android.minSdkVersion = (AndroidSdkVersions)24;          // Android 7.0
            PlayerSettings.Android.targetSdkVersion = (AndroidSdkVersions)36;       // Android 16: Google Play's minimum since August 2026
            PlayerSettings.Android.forceInternetPermission = true;                  // the online game uses .NET sockets, which Unity does not look for
            PlayerSettings.Android.applicationEntry = AndroidApplicationEntry.Activity;
            // App Store Connect asks for iOS 15 or later from April 2027 (upload warning 90068)
            PlayerSettings.iOS.targetOSVersionString = "15.0";
            // "Sign in with Google / Apple" runs in the browser; its last page offers chesscivilizations://signin to come back
            PlayerSettings.iOS.iOSUrlSchemes = new[] { "chesscivilizations" };

            var icon = AssetDatabase.LoadAssetAtPath<Texture2D>(IconPath);
            if (icon != null)
                PlayerSettings.SetIcons(NamedBuildTarget.Unknown, new[] { icon }, IconKind.Any);
            else
                Debug.LogWarning("Chess Civilizations: app icon not found at " + IconPath);

            AssetDatabase.SaveAssets();
            Debug.Log("Chess Civilizations: mobile Player Settings applied (bundle id " + BundleId + ").");
        }

        /// <summary>Phones run upright (the portrait phone layout), tablets and desktops in landscape: the app
        /// picks at start (Boot.ApplyOrientation), so the build allows both; landscape either way up.</summary>
        static void Orientation()
        {
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.AutoRotation;
            PlayerSettings.allowedAutorotateToPortrait = true;
            PlayerSettings.allowedAutorotateToPortraitUpsideDown = false;
            PlayerSettings.allowedAutorotateToLandscapeLeft = true;
            PlayerSettings.allowedAutorotateToLandscapeRight = true;
            PlayerSettings.statusBarHidden = true;
        }
    }
}
