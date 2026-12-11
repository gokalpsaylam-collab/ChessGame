// UciAsync – the UCI protocol without blocking: for a WebGL build, where Stockfish runs in a Web Worker and
// there are no threads to wait on (web: StockfishClient in src/ai/AIController.ts, the same commands).
// Lines from the engine arrive through Feed; Poll(now) expires the waits (no timers in WebGL), so the
// owner calls it every frame. Plain .NET, so the tests drive it with a real engine over a process pipe.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace ChessCiv.Core
{
    public sealed class UciAsync
    {
        readonly Action<string> send;
        readonly object gate = new object();
        readonly List<Wait> waits = new List<Wait>();
        double now;
        int skill = -1;
        Task<bool> started;
        Task chain = Task.CompletedTask;   // one search at a time, in the order asked

        sealed class Wait { public Func<string, bool> Match; public TaskCompletionSource<string> Done; public double Deadline; }

        public string Name { get; private set; } = "";
        /// <summary>False once the engine failed to start or stopped answering.</summary>
        public bool Alive { get; private set; } = true;

        public UciAsync(Action<string> send) { this.send = send; }

        /// <summary>A line printed by the engine.</summary>
        public void Feed(string line)
        {
            if (line == null) return;
            if (line.StartsWith("id name ")) Name = line.Substring(8).Trim();
            List<Wait> hit;
            lock (gate) { hit = waits.Where(w => w.Match(line)).ToList(); foreach (var w in hit) waits.Remove(w); }
            foreach (var w in hit) w.Done.TrySetResult(line);
        }

        /// <summary>Advances the clock (seconds) and ends the waits that ran out (they give null).</summary>
        public void Poll(double nowSeconds)
        {
            List<Wait> late;
            lock (gate) { now = nowSeconds; late = waits.Where(w => w.Deadline <= now).ToList(); foreach (var w in late) waits.Remove(w); }
            foreach (var w in late) w.Done.TrySetResult(null);
        }

        /// <summary>Sends a command (or none) and gives the first later line that matches, or null after the timeout.</summary>
        Task<string> Ask(string command, Func<string, bool> match, double timeoutSeconds)
        {
            var w = new Wait { Match = match, Done = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously) };
            lock (gate) { w.Deadline = now + timeoutSeconds; waits.Add(w); }
            if (command != null) send(command);
            return w.Done.Task;
        }

        /// <summary>"uci" → "uciok", then "isready" → "readyok"; once.</summary>
        public Task<bool> Start(double timeoutSeconds = 20)
        {
            return started ??= Run();
            async Task<bool> Run()
            {
                // one wait for "uciok": lines can arrive in a burst before an await resumes, so the name is taken in Feed
                bool ok = await Ask("uci", l => l == "uciok", timeoutSeconds) != null
                    && await Ask("isready", l => l == "readyok", timeoutSeconds) != null;
                if (!ok) Alive = false;
                return ok;
            }
        }

        /// <summary>The engine's move for the position (FEN), or null. As UciEngine.BestMove: depth or movetime (ms) limits the search.</summary>
        public Task<string> BestMove(string fen, int skillLevel, int depth, int movetime, double timeoutSeconds = 15)
        {
            Task<string> run;
            lock (gate) { run = Next(); chain = run; }
            return run;
            async Task<string> Next()
            {
                try { await chain; } catch { }
                if (!await Start() || !Alive) return null;
                if (skillLevel != skill) { send($"setoption name Skill Level value {Math.Max(0, Math.Min(20, skillLevel))}"); skill = skillLevel; }
                send("position fen " + fen);
                if (await Ask("isready", l => l == "readyok", timeoutSeconds) == null) { Alive = false; return null; }
                var line = await Ask(movetime > 0 ? $"go movetime {movetime}" : $"go depth {Math.Max(1, depth)}", l => l.StartsWith("bestmove"), timeoutSeconds);
                if (line == null) { send("stop"); await Ask(null, l => l.StartsWith("bestmove"), 1); return null; }
                var parts = line.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                return parts.Length > 1 && parts[1] != "(none)" && parts[1] != "0000" ? parts[1] : null;
            }
        }

        /// <summary>Post-game analysis (as UciEngine.Analyse): full strength, the last score (side to move) and the best move, or null.</summary>
        public Task<RawEval?> Analyse(string fen, int movetime = 400, double timeoutSeconds = 8)
        {
            Task<RawEval?> run;
            lock (gate) { run = Next(); chain = run; }
            return run;
            async Task<RawEval?> Next()
            {
                try { await chain; } catch { }
                if (!await Start() || !Alive) return null;
                if (skill != 20) { send("setoption name Skill Level value 20"); skill = 20; }
                send("position fen " + fen);
                if (await Ask("isready", l => l == "readyok", timeoutSeconds) == null) { Alive = false; return null; }
                int? cp = null, mate = null;
                var line = await Ask($"go depth 14 movetime {movetime}", l =>
                {
                    // every info line with a score passes through here; the last one before "bestmove" counts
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
                }, timeoutSeconds);
                if (line == null) { send("stop"); await Ask(null, l => l.StartsWith("bestmove"), 1); return null; }
                if (cp == null && mate == null) return null;
                var parts = line.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                string best = parts.Length > 1 && parts[1] != "(none)" && parts[1] != "0000" ? parts[1] : null;
                return new RawEval { Cp = cp, Mate = mate, Best = best };
            }
        }

        public async Task<ChessAI.Result> Choose(ChessBoard board, int level)
        {
            var (s, depth, movetime) = UciEngine.Profile(level);
            return ToResult(board, await BestMove(board.Fen(), s, depth, movetime));
        }

        public async Task<ChessAI.Result> Hint(ChessBoard board) => ToResult(board, await BestMove(board.Fen(), 20, 0, 700));

        static ChessAI.Result ToResult(ChessBoard board, string uci)
        {
            if (uci == null) return new ChessAI.Result();
            var m = board.LegalMoves().FirstOrDefault(x => x.Uci == uci);
            return m.Uci == uci ? new ChessAI.Result { Move = m, Found = true } : new ChessAI.Result();
        }
    }
}
