// UciEngine – a chess engine in its own process, spoken to over the UCI protocol (stdin / stdout).
// The app uses it for Stockfish in Training mode on desktop and Android (web: src/ai/AIController.ts, the
// same skill and depth profiles). Plain .NET, so the tests drive a real engine outside Unity.
// The process is reached through an IUciPipe: a .NET process here, Java's ProcessBuilder on Android (App/Engine.cs).
// Calls are synchronous and meant for a worker thread; one search at a time.
using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Linq;

namespace ChessCiv.Core
{
    /// <summary>A running engine's standard input and output, one line at a time.</summary>
    public interface IUciPipe : IDisposable
    {
        /// <summary>Called with every line the engine prints (from any thread).</summary>
        event Action<string> Line;
        void Write(string line);
        bool Exited { get; }
        /// <summary>Asks the engine to stop (after "quit"), waiting up to the given time.</summary>
        void Close(int waitMs);
    }

    /// <summary>The engine as a .NET child process (desktop players and the tests).</summary>
    public sealed class ProcessPipe : IUciPipe
    {
        readonly Process p;
        public event Action<string> Line;
        ProcessPipe(Process p) { this.p = p; }

        public static ProcessPipe Start(string file, string arguments = "")
        {
            try
            {
                var p = new Process
                {
                    StartInfo = new ProcessStartInfo(file, arguments)
                    {
                        UseShellExecute = false, CreateNoWindow = true,
                        RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                    },
                    EnableRaisingEvents = true,
                };
                if (!p.Start()) return null;
                var pipe = new ProcessPipe(p);
                p.OutputDataReceived += (_, a) => { if (a.Data != null) pipe.Line?.Invoke(a.Data); };
                p.ErrorDataReceived += (_, __) => { };
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                return pipe;
            }
            catch { return null; }
        }

        public void Write(string line) { p.StandardInput.WriteLine(line); p.StandardInput.Flush(); }
        public bool Exited { get { try { return p.HasExited; } catch { return true; } } }
        public void Close(int waitMs) { try { if (!p.HasExited && !p.WaitForExit(waitMs)) p.Kill(); } catch { } }
        public void Dispose() { try { p.Dispose(); } catch { } }
    }

    public sealed class UciEngine : IDisposable
    {
        /// <summary>The web game's levels: Stockfish skill (0–20) and depth or move time per level 1–8.</summary>
        public static (int skill, int depth, int movetime) Profile(int level) => AiLevels.Uci(level);

        readonly IUciPipe process;
        readonly BlockingCollection<string> lines = new BlockingCollection<string>();
        readonly object gate = new object();
        public string Name { get; private set; } = "";
        public bool Alive => !disposed && !process.Exited;
        bool disposed;
        int skill = -1;

        UciEngine(IUciPipe p) { process = p; p.Line += l => lines.Add(l); }

        /// <summary>Starts the engine and waits for "uciok" and "readyok"; null if it cannot be started or does not answer.</summary>
        public static UciEngine Start(string file, string arguments = "", int timeoutMs = 10000) => Start(ProcessPipe.Start(file, arguments), timeoutMs);

        /// <summary>Speaks UCI over an engine that is already running (see IUciPipe); null if it does not answer.</summary>
        public static UciEngine Start(IUciPipe pipe, int timeoutMs = 10000)
        {
            if (pipe == null) return null;
            var e = new UciEngine(pipe);
            try
            {
                e.Send("uci");
                var id = e.WaitFor(l => l == "uciok" || l.StartsWith("id name "), timeoutMs);
                if (id != null && id.StartsWith("id name ")) { e.Name = id.Substring(8).Trim(); id = e.WaitFor(l => l == "uciok", timeoutMs); }
                if (id == null || !e.Ready(timeoutMs)) { e.Dispose(); return null; }
            }
            catch { e.Dispose(); return null; }
            return e;
        }

        void Send(string command) => process.Write(command);

        /// <summary>The next output line that matches (earlier lines are dropped); null on timeout or exit.</summary>
        string WaitFor(Func<string, bool> match, int timeoutMs)
        {
            var sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                if (lines.TryTake(out var line, 50)) { if (match(line)) return line; }
                else if (process.Exited) return null;
            }
            return null;
        }

        bool Ready(int timeoutMs)
        {
            Send("isready");
            return WaitFor(l => l == "readyok", timeoutMs) != null;
        }

        /// <summary>The engine's move for the position (FEN), or null when it has none or does not answer in time.
        /// <paramref name="depth"/> or <paramref name="movetime"/> (ms) limits the search.</summary>
        public string BestMove(string fen, int skillLevel, int depth, int movetime, int timeoutMs = 15000)
        {
            lock (gate)
            {
                if (!Alive) return null;
                try
                {
                    while (lines.TryTake(out _)) { }
                    if (skillLevel != skill) { Send($"setoption name Skill Level value {Math.Max(0, Math.Min(20, skillLevel))}"); skill = skillLevel; }
                    Send("position fen " + fen);
                    if (!Ready(timeoutMs)) return null;
                    Send(movetime > 0 ? $"go movetime {movetime}" : $"go depth {Math.Max(1, depth)}");
                    var line = WaitFor(l => l.StartsWith("bestmove"), timeoutMs);
                    if (line == null) { Send("stop"); WaitFor(l => l.StartsWith("bestmove"), 1000); return null; }
                    var parts = line.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                    return parts.Length > 1 && parts[1] != "(none)" && parts[1] != "0000" ? parts[1] : null;
                }
                catch { return null; }
            }
        }

        /// <summary>Post-game analysis: full strength, the score (side to move) and best move of the position, or null.</summary>
        public RawEval? Analyse(string fen, int movetime = 400, int timeoutMs = 8000)
        {
            lock (gate)
            {
                if (!Alive) return null;
                try
                {
                    while (lines.TryTake(out _)) { }
                    if (skill != 20) { Send("setoption name Skill Level value 20"); skill = 20; }
                    Send("position fen " + fen);
                    if (!Ready(timeoutMs)) return null;
                    Send($"go depth 14 movetime {movetime}");
                    int? cp = null, mate = null;
                    var line = WaitFor(l =>
                    {
                        if (l.StartsWith("info ") && l.Contains(" score "))
                        {
                            var w = l.Split(' ');
                            int i = Array.IndexOf(w, "score");
                            if (i >= 0 && i + 2 < w.Length && int.TryParse(w[i + 2], out int v))
                            {
                                if (w[i + 1] == "cp") { cp = v; mate = null; }
                                else if (w[i + 1] == "mate") { mate = v; cp = null; }
                            }
                        }
                        return l.StartsWith("bestmove");
                    }, timeoutMs);
                    if (line == null) { Send("stop"); WaitFor(l => l.StartsWith("bestmove"), 1000); return null; }
                    var parts = line.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                    string best = parts.Length > 1 && parts[1] != "(none)" && parts[1] != "0000" ? parts[1] : null;
                    if (cp == null && mate == null) return null;
                    return new RawEval { Cp = cp, Mate = mate, Best = best };
                }
                catch { return null; }
            }
        }

        /// <summary>The engine's move as a legal move of the board (copy), or a result with Found = false.</summary>
        public ChessAI.Result Choose(ChessBoard board, int level)
        {
            var (s, depth, movetime) = Profile(level);
            return ToResult(board, BestMove(board.Fen(), s, depth, movetime));
        }

        /// <summary>A hint: full strength for a short time (the opponent's skill is restored on its next move).</summary>
        public ChessAI.Result Hint(ChessBoard board) => ToResult(board, BestMove(board.Fen(), 20, 0, 700));

        static ChessAI.Result ToResult(ChessBoard board, string uci)
        {
            if (uci == null) return new ChessAI.Result();
            var m = board.LegalMoves().FirstOrDefault(x => x.Uci == uci);
            return m.Uci == uci ? new ChessAI.Result { Move = m, Found = true } : new ChessAI.Result();
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            try { if (!process.Exited) { Send("quit"); process.Close(500); } } catch { }
            try { process.Dispose(); } catch { }
        }
    }
}
