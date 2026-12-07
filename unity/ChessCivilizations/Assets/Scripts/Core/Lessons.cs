// Lessons (Tutorial mode), from the web game's src/progress/lessons.ts – each lesson is a start
// position, a short task and the move(s) that complete it. Only the learner moves; a legal move that
// is not the answer is refused and counted as a mistake (no mistakes = flawless). The first
// completion of each lesson gives game points once (Balance.LessonFirst); lessons can be replayed.
using System;

namespace ChessCiv.Core
{
    public class Lesson
    {
        /// <summary>Permanent id (achievements refer to it).</summary>
        public string Id, Fen, Focus;
        public Side Side;
        /// <summary>The move(s) that complete the task, in UCI.</summary>
        public string[] Answers;
        public string TitleEn, TitleTr, TaskEn, TaskTr, HintEn, HintTr;
        public string Title => Lang.Tr ? TitleTr : TitleEn;
        public string Task => Lang.Tr ? TaskTr : TaskEn;
        public string Hint => Lang.Tr ? HintTr : HintEn;
        public bool IsAnswer(string uci) => Array.IndexOf(Answers, uci) >= 0;
    }

    public static class Lessons
    {
        public static readonly Lesson[] All =
        {
            new Lesson { Id = "castle", Fen = "r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 4 8", Side = Side.White, Answers = new[] { "e1g1" }, Focus = "e1",
                TitleEn = "Short Castling", TitleTr = "Kısa Rok", TaskEn = "Bring your king to safety: castle short (king e1 to g1, rook h1 to f1).", TaskTr = "Şahını güvenceye al: kısa rok yap (Şah e1’den g1’e, kale h1’den f1’e).", HintEn = "Move the king two squares right, to g1. The rook jumps to f1 by itself.", HintTr = "Şahı iki kare sağa, g1’e taşı. Kale kendiliğinden f1’e geçer." },
            new Lesson { Id = "castle-long", Fen = "r3k2r/ppp2ppp/2nqbn2/2bpp3/3PP3/2NQBN2/PPP2PPP/R3K2R w KQkq - 0 9", Side = Side.White, Answers = new[] { "e1c1" }, Focus = "e1",
                TitleEn = "Long Castling", TitleTr = "Uzun Rok", TaskEn = "Castle long on the queenside (king e1 to c1, rook a1 to d1).", TaskTr = "Vezir kanadına uzun rok yap (Şah e1’den c1’e, kale a1’den d1’e).", HintEn = "Move the king two squares left, to c1.", HintTr = "Şahı iki kare sola, c1’e taşı." },
            new Lesson { Id = "en-passant", Fen = "rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3", Side = Side.White, Answers = new[] { "e5f6" }, Focus = "e5",
                TitleEn = "En Passant", TitleTr = "Geçerken Alma", TaskEn = "Black’s pawn just jumped from f7 to f5. Capture it en passant with your e5 pawn.", TaskTr = "Siyah piyon f7’den f5’e iki kare ilerledi. e5’teki piyonunla onu geçerken al.", HintEn = "Move your pawn diagonally to f6: the pawn on f5 is taken off.", HintTr = "Piyonunu çapraz f6’ya taşı: f5’teki piyon tahtadan kalkar." },
            new Lesson { Id = "promotion", Fen = "6k1/1P3ppp/8/8/8/8/5PPP/6K1 w - - 0 1", Side = Side.White, Answers = new[] { "b7b8q" }, Focus = "b7",
                TitleEn = "Promotion", TitleTr = "Terfi", TaskEn = "Push your pawn to the last rank and promote it to a queen.", TaskTr = "Piyonunu son sıraya ilerlet ve vezire terfi ettir.", HintEn = "Push the b7 pawn to b8 and pick the queen in the promotion window.", HintTr = "b7’deki piyonu b8’e sür ve terfi penceresinde veziri seç." },
            new Lesson { Id = "back-rank", Fen = "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", Side = Side.White, Answers = new[] { "a1a8" }, Focus = "a1",
                TitleEn = "Back-Rank Mate", TitleTr = "Arka Sıra Matı", TaskEn = "Black’s king is trapped behind its own pawns. Checkmate in one move.", TaskTr = "Siyah şah kendi piyonlarının arkasında sıkıştı. Tek hamlede mat et.", HintEn = "Lift your rook to the eighth rank, a8.", HintTr = "Kaleni sekizinci sıraya, a8’e çıkar." },
            new Lesson { Id = "fork", Fen = "q3k3/8/8/1N6/8/8/8/4K3 w - - 0 1", Side = Side.White, Answers = new[] { "b5c7" }, Focus = "b5",
                TitleEn = "Knight Fork", TitleTr = "At Çatalı", TaskEn = "Check the king with your knight while attacking the queen at the same time.", TaskTr = "Atınla şaha şah çekerken aynı anda veziri de tehdit et.", HintEn = "On c7 the knight hits both the king on e8 and the queen on a8.", HintTr = "At c7’de hem e8’deki şahı hem a8’deki veziri görür." },
        };

        public static Lesson Get(string id) => Array.Find(All, l => l.Id == id);
    }
}
