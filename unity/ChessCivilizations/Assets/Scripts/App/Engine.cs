// Stockfish for every game against the computer (Single and Training), its hints and the post-game analysis,
// as the web game uses Stockfish WASM:
//   desktop  a Stockfish executable in StreamingAssets/Stockfish (see the README there), as its own process
//   Android  the arm64 Stockfish binary packed as a native library (Plugins/Android/libs/arm64-v8a/libstockfish.so),
//            started from the app's native library folder through java.lang.ProcessBuilder
//   WebGL    the web game's own "lite single-threaded" WASM build in a Web Worker (Plugins/WebGL/CCStockfish.jslib;
//            the build copies it into StreamingAssets/Stockfish/web, Editor/StockfishWebBuild.cs)
//   iOS      apps may not start other programs, so iOS (and any build without the engine) uses the built-in engine.
// None of the engine files is part of the project (GPL-3.0); without them the built-in engine plays.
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

        static bool Desktop =>
            Application.platform == RuntimePlatform.WindowsPlayer || Application.platform == RuntimePlatform.WindowsEditor
            || Application.platform == RuntimePlatform.OSXPlayer || Application.platform == RuntimePlatform.OSXEditor
            || Application.platform == RuntimePlatform.LinuxPlayer || Application.platform == RuntimePlatform.LinuxEditor;

        public static bool Supported => Desktop || Application.platform == RuntimePlatform.Android || Application.platform == RuntimePlatform.WebGLPlayer;

        public static string FilePath => System.IO.Path.Combine(Application.streamingAssetsPath, "Stockfish",
            Application.platform == RuntimePlatform.WindowsPlayer || Application.platform == RuntimePlatform.WindowsEditor ? "stockfish.exe" : "stockfish");

        public static State Status
        {
            get
            {
#if UNITY_WEBGL && !UNITY_EDITOR
                return Web.Status;
#else
                return starting == null ? (Supported ? State.Off : State.Fallback)
                    : !starting.IsCompleted ? State.Loading : starting.Result != null && starting.Result.Alive ? State.Ready : State.Fallback;
#endif
            }
        }

        /// <summary>The running engine (desktop, Android), or null (not started yet, still starting, missing or failed).</summary>
        public static UciEngine Engine => starting != null && starting.IsCompleted && starting.Result != null && starting.Result.Alive ? starting.Result : null;

        /// <summary>Starts the engine in the background (once); a no-op where it cannot run.</summary>
        public static void Warm()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            Web.Warm();
#else
            if (starting != null && !(starting.IsCompleted && (starting.Result == null || !starting.Result.Alive))) return;
            if (!Supported) return;
#if UNITY_ANDROID && !UNITY_EDITOR
            var lib = AndroidPipe.LibraryPath();   // Java is asked on the main thread
            starting = lib == null ? Task.FromResult<UciEngine>(null) : Task.Run(() => UciEngine.Start(AndroidPipe.Start(lib), 15000));
#else
            var path = FilePath;   // Unity's paths are read on the main thread
            if (!System.IO.File.Exists(path)) { starting = Task.FromResult<UciEngine>(null); return; }
            starting = Task.Run(() => UciEngine.Start(path));
#endif
            if (!hooked) { hooked = true; Application.quitting += () => Engine?.Dispose(); }
#endif
        }

        /// <summary>The engine's move for the position at the level (1–8), or null when Stockfish is not ready (use the built-in engine).</summary>
        public static Task<ChessAI.Result> Choose(ChessBoard board, int level)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            return Web.Ready ? Web.Uci.Choose(board, level) : null;
#else
            var sf = Engine;
            return sf == null ? null : Task.Run(() => sf.Choose(board, level));
#endif
        }

        /// <summary>A hint at full strength for a short time, or null when Stockfish is not ready.</summary>
        public static Task<ChessAI.Result> Hint(ChessBoard board)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            return Web.Ready ? Web.Uci.Hint(board) : null;
#else
            var sf = Engine;
            return sf == null ? null : Task.Run(() => sf.Hint(board));
#endif
        }

        /// <summary>The post-game analysis of one position at full strength, or null when Stockfish is not ready (use the built-in engine).
        /// Desktop and Android search on a worker thread; WebGL asks the worker and resumes on the main thread.</summary>
        public static System.Func<string, Task<RawEval?>> Analyser()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            if (!Web.Ready) return null;
            var uci = Web.Uci;
            return fen => uci.Analyse(fen);
#else
            var sf = Engine;
            if (sf == null) return null;
            return fen => Task.Run(() => sf.Analyse(fen));
#endif
        }

        /// <summary>A line for the setup screen: which engine the computer plays with.</summary>
        public static string Line()
        {
            var s = Status;
#if UNITY_WEBGL && !UNITY_EDITOR
            string name = Web.Uci?.Name is string n && n.Length > 0 ? n : "Stockfish";
#else
            string name = Engine?.Name is string n && n.Length > 0 ? n : "Stockfish";
#endif
            return s == State.Ready ? $"{Lang.T("Engine")}: {name} (GPL-3.0) · {Lang.T("ready")}"
                : s == State.Loading ? $"{Lang.T("Engine")}: Stockfish · {Lang.T("loading…")}"
                : $"{Lang.T("Engine")}: {Lang.T("built-in engine")}";
        }

#if UNITY_WEBGL && !UNITY_EDITOR
        /// <summary>The web game's Stockfish WASM in a Web Worker; its lines come back through a callback,
        /// and a small component polls the clock so a silent engine times out.</summary>
        static class Web
        {
            public static UciAsync Uci;
            static Task<bool> started;
            public static bool Ready => started != null && started.IsCompleted && started.Result && Uci.Alive;
            public static State Status => started == null ? State.Off : !started.IsCompleted ? State.Loading : Ready ? State.Ready : State.Fallback;

            delegate void LineCallback(string line);   // IL2CPP cannot marshal generic delegates such as Action<string>
            [System.Runtime.InteropServices.DllImport("__Internal")] static extern int CC_SfStart(string url, LineCallback onLine);
            [System.Runtime.InteropServices.DllImport("__Internal")] static extern void CC_SfPost(string command);

            [AOT.MonoPInvokeCallback(typeof(LineCallback))]
            static void OnLine(string line)
            {
                if (line == "__error__") { Uci?.Poll(double.MaxValue); return; }
                Uci?.Feed(line);
            }

            public static void Warm()
            {
                if (started != null && !(started.IsCompleted && !Ready)) return;
                var url = Application.streamingAssetsPath + "/Stockfish/web/stockfish-19-lite-single.js";
                Uci = new UciAsync(c => CC_SfPost(c));
                if (CC_SfStart(url, OnLine) == 0) { started = Task.FromResult(false); return; }
                var pump = new GameObject("StockfishClock").AddComponent<Clock>();
                Object.DontDestroyOnLoad(pump.gameObject);
                started = Uci.Start();
            }

            class Clock : MonoBehaviour { void Update() => Uci?.Poll(Time.realtimeSinceStartupAsDouble); }
        }
#endif

#if UNITY_ANDROID && !UNITY_EDITOR
        /// <summary>The engine's stdin and stdout through Java (System.Diagnostics.Process does not run under IL2CPP on Android).
        /// The binary must be in the native library folder: only there may an app run a file (Android 10+).</summary>
        sealed class AndroidPipe : IUciPipe
        {
            readonly AndroidJavaObject process, writer;
            volatile bool exited;
            public event System.Action<string> Line;

            public static string LibraryPath()
            {
                try
                {
                    using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                    using var activity = player.GetStatic<AndroidJavaObject>("currentActivity");
                    using var info = activity.Call<AndroidJavaObject>("getApplicationInfo");
                    var path = info.Get<string>("nativeLibraryDir") + "/libstockfish.so";
                    using var file = new AndroidJavaObject("java.io.File", path);
                    return file.Call<bool>("exists") && file.Call<bool>("canExecute") ? path : null;
                }
                catch { return null; }
            }

            AndroidPipe(AndroidJavaObject p)
            {
                process = p;
                using var stdin = p.Call<AndroidJavaObject>("getOutputStream");
                writer = new AndroidJavaObject("java.io.PrintWriter", stdin, true);
            }

            /// <summary>Starts the binary (on a worker thread) and a reader thread for its output; null if it cannot run.</summary>
            public static AndroidPipe Start(string path)
            {
                AndroidJNI.AttachCurrentThread();
                try
                {
                    using var builder = new AndroidJavaObject("java.lang.ProcessBuilder", new object[] { new[] { path } });
                    builder.Call<AndroidJavaObject>("redirectErrorStream", true)?.Dispose();
                    var pipe = new AndroidPipe(builder.Call<AndroidJavaObject>("start"));
                    var reader = new System.Threading.Thread(pipe.Read) { IsBackground = true, Name = "Stockfish output" };
                    reader.Start();
                    return pipe;
                }
                catch { return null; }
            }

            void Read()
            {
                AndroidJNI.AttachCurrentThread();
                try
                {
                    using var stdout = process.Call<AndroidJavaObject>("getInputStream");
                    using var isr = new AndroidJavaObject("java.io.InputStreamReader", stdout);
                    using var br = new AndroidJavaObject("java.io.BufferedReader", isr);
                    while (true)
                    {
                        var line = br.Call<string>("readLine");
                        if (line == null) break;
                        Line?.Invoke(line);
                    }
                }
                catch { }
                finally { exited = true; AndroidJNI.DetachCurrentThread(); }
            }

            public void Write(string line)
            {
                AndroidJNI.AttachCurrentThread();
                writer.Call("println", line);   // auto-flush
            }

            public bool Exited => exited;

            public void Close(int waitMs)
            {
                AndroidJNI.AttachCurrentThread();
                var until = System.DateTime.UtcNow.AddMilliseconds(waitMs);
                while (!exited && System.DateTime.UtcNow < until) System.Threading.Thread.Sleep(20);
                if (!exited) try { process.Call("destroy"); } catch { }
            }

            public void Dispose() { try { writer.Dispose(); process.Dispose(); } catch { } }
        }
#endif
    }
}
