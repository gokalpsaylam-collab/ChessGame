// Android only: the phone's navigation buttons stay hidden. Unity hides them at the start, but they come back with
// the on-screen keyboard (or another app's window) and then stay over the bottom buttons of the game, taking their
// taps. They are hidden again whenever the keyboard closes or the game gets the focus back; a swipe from the edge
// still shows them for a moment.
using UnityEngine;

namespace ChessCiv.App
{
    public class SystemBars : MonoBehaviour
    {
#if UNITY_ANDROID && !UNITY_EDITOR
        // View.SYSTEM_UI_FLAG_ LAYOUT_STABLE | LAYOUT_HIDE_NAVIGATION | LAYOUT_FULLSCREEN | HIDE_NAVIGATION | FULLSCREEN | IMMERSIVE_STICKY
        const int Immersive = 0x100 | 0x200 | 0x400 | 0x2 | 0x4 | 0x1000;

        bool typing;
        int left;        // tries still to come: the keyboard's window needs a moment to go
        float next;

        void OnApplicationFocus(bool focus) { if (focus) Again(); }

        void Again() { left = 3; next = Time.unscaledTime + 0.15f; }

        void Update()
        {
            bool open = TouchScreenKeyboard.visible;
            if (typing && !open) Again();
            typing = open;
            if (left <= 0 || open || Time.unscaledTime < next) return;
            left--; next = Time.unscaledTime + 0.6f;
            Hide();
        }

        static void Hide()
        {
            try
            {
                using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                var activity = player.GetStatic<AndroidJavaObject>("currentActivity");
                activity.Call("runOnUiThread", new AndroidJavaRunnable(() =>
                {
                    using (activity)
                    using (var window = activity.Call<AndroidJavaObject>("getWindow"))
                    using (var view = window.Call<AndroidJavaObject>("getDecorView"))
                        view.Call("setSystemUiVisibility", Immersive);
                }));
            }
            catch (System.Exception e) { Debug.LogWarning("Navigation bar: " + e.Message); }
        }
#endif
    }
}
