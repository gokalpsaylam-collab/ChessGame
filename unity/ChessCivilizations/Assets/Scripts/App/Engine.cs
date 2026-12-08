// Stockfish in Training mode (desktop builds), as the web game's Training uses Stockfish WASM.
// The executable is not part of the project (GPL-3.0, and one binary per platform): put it in
// StreamingAssets/Stockfish (see the README there). Phones, tablets and WebGL cannot start a
// separate process, so they, and a desktop build without the file, use the built-in engine.
using System.Threading.Tasks;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public static class Stockfish
    {
        public enum State { Off, Loading, Ready, Fallback }
        static Task<UciEngine> starting;
        static bool hooked;

        public static bool Supported =>
            Application.platform == RuntimePlatform.WindowsPlayer || Application.platform == RuntimePlatform.WindowsEditor
            || Application.platform == RuntimePlatform.OSXPlayer || Application.platform == RuntimePlatform.OSXEditor
            || Application.platform == RuntimePlatform.LinuxPlayer || Application.platform == RuntimePlatform.LinuxEditor;

        public static string FilePath => System.IO.Path.Combine(Application.streamingAssetsPath, "Stockfish",
            Application.platform == RuntimePlatform.WindowsPlayer || Application.platform == RuntimePlatform.WindowsEditor ? "stockfish.exe" : "stockfish");

        public static State Status => starting == null ? (Supported && System.IO.File.Exists(FilePath) ? State.Off : State.Fallback)
            : !starting.IsCompleted ? State.Loading : starting.Result != null && starting.Result.Alive ? State.Ready : State.Fallback;

        /// <summary>The running engine, or null (not started yet, still starting, missing or failed).</summary>
        public static UciEngine Engine => starting != null && starting.IsCompleted && starting.Result != null && starting.Result.Alive ? starting.Result : null;

        /// <summary>Starts the engine in the background (once); a no-op where it cannot run.</summary>
        public static void Warm()
        {
            if (starting != null && !(starting.IsCompleted && (starting.Result == null || !starting.Result.Alive))) return;
            if (!Supported) return;
            var path = FilePath;   // Unity's paths are read on the main thread
            if (!System.IO.File.Exists(path)) { starting = Task.FromResult<UciEngine>(null); return; }
            starting = Task.Run(() => UciEngine.Start(path));
            if (!hooked) { hooked = true; Application.quitting += () => Engine?.Dispose(); }
        }

        /// <summary>A line for the setup screen: which engine Training uses.</summary>
        public static string Line()
        {
            var s = Status;
            string name = Engine?.Name is string n && n.Length > 0 ? n : "Stockfish";
            return s == State.Ready ? $"{Lang.T("Engine")}: {name} (GPL-3.0) · {Lang.T("ready")}"
                : s == State.Loading ? $"{Lang.T("Engine")}: Stockfish · {Lang.T("loading…")}"
                : $"{Lang.T("Engine")}: {Lang.T("built-in engine")}";
        }
    }
}
