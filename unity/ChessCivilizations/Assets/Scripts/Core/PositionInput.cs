// Custom start positions (web: src/core/positionInput.ts): a FEN, or a PGN whose moves are replayed
// so undo, repetition and the move list all work from the loaded game.
using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace ChessCiv.Core
{
    public class PositionResult
    {
        public bool Ok;
        /// <summary>"empty", "invalid_fen", "invalid_pgn" or "game_over".</summary>
        public string Error;
        public string Fen;
        /// <summary>Moves (UCI) to replay from Fen.</summary>
        public List<string> Moves = new List<string>();
        public static PositionResult Fail(string e) => new PositionResult { Error = e };
    }

    public static class PositionInput
    {
        static readonly Regex FenStart = new Regex(@"^[pnbrqkPNBRQK1-8/]+\s+[wb]\s");

        public static PositionResult Parse(string text)
        {
            var src = (text ?? "").Trim();
            if (src.Length == 0) return PositionResult.Fail("empty");
            if (FenStart.IsMatch(src) && !src.Contains("\n"))
            {
                if (!ValidFen(src)) return PositionResult.Fail("invalid_fen");
                var b = new ChessBoard(src);
                if (IsOver(b)) return PositionResult.Fail("game_over");
                return new PositionResult { Ok = true, Fen = b.Fen() };
            }
            return ParsePgn(src);
        }

        static bool IsOver(ChessBoard b) => b.LegalMoves().Count == 0 || b.AutomaticEnd() != GameOverReason.None;

        /// <summary>Six fields, eight ranks of eight squares, one king each, no pawn on the first or last rank,
        /// sensible castling / en-passant fields, and the side not to move is not in check.</summary>
        public static bool ValidFen(string fen)
        {
            var f = Regex.Split(fen.Trim(), @"\s+");
            if (f.Length != 6) return false;
            var ranks = f[0].Split('/');
            if (ranks.Length != 8) return false;
            int wk = 0, bk = 0;
            for (int r = 0; r < 8; r++)
            {
                int n = 0; bool lastDigit = false;
                foreach (char c in ranks[r])
                {
                    if (c >= '1' && c <= '8') { if (lastDigit) return false; n += c - '0'; lastDigit = true; continue; }
                    lastDigit = false;
                    if ("pnbrqkPNBRQK".IndexOf(c) < 0) return false;
                    if ((c == 'p' || c == 'P') && (r == 0 || r == 7)) return false;
                    if (c == 'K') wk++; if (c == 'k') bk++;
                    n++;
                }
                if (n != 8) return false;
            }
            if (wk != 1 || bk != 1) return false;
            if (f[1] != "w" && f[1] != "b") return false;
            if (f[2] != "-" && !Regex.IsMatch(f[2], "^K?Q?k?q?$")) return false;
            if (f[3] != "-" && !Regex.IsMatch(f[3], f[1] == "w" ? "^[a-h]6$" : "^[a-h]3$")) return false;
            if (!int.TryParse(f[4], out int half) || half < 0) return false;
            if (!int.TryParse(f[5], out int full) || full < 1) return false;
            var b = new ChessBoard(fen);
            return !b.InCheck(Piece.Other(b.Turn));
        }

        static string CleanSan(string s) => s.Replace("+", "").Replace("#", "").Replace("!", "").Replace("?", "").Replace("0-0-0", "O-O-O").Replace("0-0", "O-O").Replace("e.p.", "");

        /// <summary>The legal move whose SAN matches (check marks and annotations ignored), or null.</summary>
        public static Move? FromSan(ChessBoard b, string san)
        {
            var want = CleanSan(san);
            foreach (var m in b.LegalMoves()) if (CleanSan(b.San(m)) == want) return m;
            return null;
        }

        static PositionResult ParsePgn(string src)
        {
            string startFen = ChessBoard.StartFen;
            bool hasFenTag = false;
            var tag = new Regex(@"\[\s*(\w+)\s+""([^""]*)""\s*\]");
            foreach (Match t in tag.Matches(src))
                if (t.Groups[1].Value == "FEN") { startFen = t.Groups[2].Value; hasFenTag = true; }
            if (hasFenTag && !ValidFen(startFen)) return PositionResult.Fail("invalid_pgn");
            var body = tag.Replace(src, " ");
            body = Regex.Replace(body, @"\{[^}]*\}|;[^\n]*", " ");      // comments
            while (Regex.IsMatch(body, @"\([^()]*\)")) body = Regex.Replace(body, @"\([^()]*\)", " ");   // variations
            body = Regex.Replace(body, @"\$\d+", " ");                    // NAGs
            var b = new ChessBoard(startFen);
            var moves = new List<string>();
            foreach (var raw in Regex.Split(body, @"\s+"))
            {
                var tok = Regex.Replace(raw, @"^\d+\.(\.\.)?", "");
                if (tok.Length == 0 || tok == "1-0" || tok == "0-1" || tok == "1/2-1/2" || tok == "*") continue;
                var m = FromSan(b, tok);
                if (m == null) return PositionResult.Fail("invalid_pgn");
                moves.Add(m.Value.Uci);
                b.Play(m.Value);
            }
            if (moves.Count == 0 && !hasFenTag) return PositionResult.Fail("invalid_pgn");
            if (IsOver(b)) return PositionResult.Fail("game_over");
            return new PositionResult { Ok = true, Fen = new ChessBoard(startFen).Fen(), Moves = moves };
        }
    }
}
