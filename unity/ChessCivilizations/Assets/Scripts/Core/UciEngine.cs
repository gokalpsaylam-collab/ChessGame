// UciEngine – a chess engine in its own process, spoken to over the UCI protocol (stdin / stdout).
// The app uses it for Stockfish in Training mode on desktop (web: src/ai/AIController.ts, the same
// skill and depth profiles). Plain .NET, so the tests drive a real engine outside Unity.
// Calls are synchronous and meant for a worker thread; one search at a time.
using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Linq;

namespace ChessCiv.Core
{
    public sealed class UciEngine : IDisposable
    {
        /// <summary>The web game's levels: Stockfish skill (0–20) and depth or move time per difficulty.</summary>
        public static (int skill, int depth, int movetime) Profile(Difficulty d) => d switch
        {
            Difficulty.Easy => (0, 2, 0),
            Difficulty.Normal => (8, 8, 0),
            _ => (20, 0, 1200),
        };

        readonly Process process;
        readonly BlockingCollection<string> lines = new BlockingCollection<string>();
        readonly object gate = new object();
        public string Name { get; private set; } = "";
        public bool Alive => !disposed && !process.HasExited;
        bool disposed;
        int skill = -1;

        UciEngine(Process p) { process = p; }

        /// <summary>Starts the engine and waits for "uciok" and "readyok"; null if it cannot be started or does not answer.</summary>
        public static UciEngine Start(string file, string arguments = "", int timeoutMs = 10000)
        {
            Process p;
            try
            {
                p = new Process
                {
                    StartInfo = new ProcessStartInfo(file, arguments)
                    {
                        UseShellExecute = false, CreateNoWindow = true,
                        RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                    },
                    EnableRaisingEvents = true,
                };
                if (!p.Start()) return null;
            }
            catch { return null; }
            var e = new UciEngine(p);
            p.OutputDataReceived += (_, a) => { if (a.Data != null) e.lines.Add(a.Data); };
            p.ErrorDataReceived += (_, __) => { };
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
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

        void Send(string command)
        {
            process.StandardInput.WriteLine(command);
            process.StandardInput.Flush();
        }

        /// <summary>The next output line that matches (earlier lines are dropped); null on timeout or exit.</summary>
        string WaitFor(Func<string, bool> match, int timeoutMs)
        {
            var sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < timeoutMs)
            {
                if (lines.TryTake(out var line, 50)) { if (match(line)) return line; }
                else if (process.HasExited) return null;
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

        /// <summary>The engine's move as a legal move of the board (copy), or a result with Found = false.</summary>
        public ChessAI.Result Choose(ChessBoard board, Difficulty d)
        {
            var (s, depth, movetime) = Profile(d);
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
            try { if (!process.HasExited) { Send("quit"); if (!process.WaitForExit(500)) process.Kill(); } } catch { }
            try { process.Dispose(); } catch { }
        }
    }
}
