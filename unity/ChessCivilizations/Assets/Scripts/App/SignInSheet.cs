// The provider's sign-in page in a sheet over the game, on iPhone and iPad (Plugins/iOS/CCAuth.swift): the player does not
// leave the game for Safari. Elsewhere the page opens in the system browser (SignInFlow.cs).
using System;

namespace ChessCiv.App
{
    public static class SignInSheet
    {
        /// <summary>Returned: the page came back to the game. Closed: by the player. Failed: it could not be shown.</summary>
        public enum End { Returned, Closed, Failed }

        /// <summary>The scheme of the game's link (chesscivilizations://signin; MobileSetup, server/app.ts callbackPage).</summary>
        const string Scheme = "chesscivilizations";

#if UNITY_IOS && !UNITY_EDITOR
        public const bool Supported = true;

        delegate void Callback(int how);
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern void CC_AuthOpen(string url, string scheme, Callback cb);
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern void CC_AuthClose();

        static System.Threading.SynchronizationContext main;
        static readonly Callback keep = Told;   // the native side holds the pointer while the sheet is open
        static Action<End> ended;

        [AOT.MonoPInvokeCallback(typeof(Callback))]
        static void Told(int how) => main.Post(_ => { var e = ended; ended = null; e?.Invoke((End)how); }, null);

        /// <summary>Shows the page; `then` hears once how the sheet went away, unless Close did it.</summary>
        public static void Open(string url, Action<End> then)
        {
            main = System.Threading.SynchronizationContext.Current;
            ended = then;
            CC_AuthOpen(url, Scheme, keep);
        }

        public static void Close()
        {
            if (ended == null) return;
            ended = null;
            CC_AuthClose();
        }
#else
        public const bool Supported = false;
        public static void Open(string url, Action<End> then) => then(End.Failed);
        public static void Close() { }
#endif
    }
}
