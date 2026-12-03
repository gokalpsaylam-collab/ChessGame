// Piece and game sounds, synthesized (a port of the web game's sound packs).
// A piece landing is a short filtered noise click driving a few damped resonant modes plus a
// low board thud; each pack has its own material and every sound has several variants.
using System;
using System.Collections.Generic;

namespace ChessCiv.Core
{
    public enum SoundPack { Wood, Marble, Felt }
    public enum SoundName { Select, Move, MoveOpponent, Capture, Castle, Check, Promote, Illegal, GameStart, Victory, Defeat, Draw }

    public static class SoundSynth
    {
        public const int Variants = 4;

        struct Mode { public double F, D, A; public Mode(double f, double d, double a) { F = f; D = d; A = a; } }
        enum Chime { Marimba, Bell, Soft }
        class Material { public Mode[] Modes; public double ClickD, ClickBright, ClickA; public Mode Thud; public Chime Chime; public double Gain; }

        static readonly Dictionary<SoundPack, Material> Materials = new Dictionary<SoundPack, Material>
        {
            [SoundPack.Wood] = new Material { Modes = new[] { new Mode(300, 0.055, 1), new Mode(640, 0.032, 0.5), new Mode(1150, 0.018, 0.22), new Mode(1900, 0.009, 0.08) }, ClickD = 0.005, ClickBright = 0.1, ClickA = 0.4, Thud = new Mode(120, 0.06, 0.5), Chime = Chime.Marimba, Gain = 1 },
            [SoundPack.Marble] = new Material { Modes = new[] { new Mode(620, 0.07, 1), new Mode(1180, 0.05, 0.5), new Mode(2050, 0.028, 0.22), new Mode(3200, 0.014, 0.08) }, ClickD = 0.004, ClickBright = 0.28, ClickA = 0.45, Thud = new Mode(160, 0.045, 0.45), Chime = Chime.Bell, Gain = 0.85 },
            [SoundPack.Felt] = new Material { Modes = new[] { new Mode(240, 0.04, 1), new Mode(520, 0.02, 0.45), new Mode(900, 0.008, 0.12) }, ClickD = 0.008, ClickBright = 0.03, ClickA = 0.35, Thud = new Mode(95, 0.07, 0.55), Chime = Chime.Soft, Gain = 1.1 },
        };

        class Rng
        {
            uint s;
            public Rng(uint seed) { s = seed == 0 ? 1 : seed; }
            public double Next() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return (s % 100000) / 100000.0; }
        }

        delegate void Writer(float[] buf, int sr, Rng rand);

        static Writer Impact(Material m, double t, double pitch = 1, double hard = 1) => (buf, sr, rand) =>
        {
            int start = (int)(t * sr);
            double Jitter() => 1 + (rand.Next() - 0.5) * 0.06;
            var modes = new List<Mode>();
            foreach (var md in m.Modes) modes.Add(new Mode(md.F * pitch * Jitter(), md.D, md.A * (0.8 + rand.Next() * 0.4)));
            modes.Add(new Mode(m.Thud.F * Jitter(), m.Thud.D, m.Thud.A));
            int len = Math.Min(buf.Length - start, (int)(0.35 * sr));
            int clickLen = (int)(m.ClickD * sr * (0.8 + rand.Next() * 0.4));
            double lp = 0.03 + m.ClickBright * 0.5, y = 0, y2 = 0;
            for (int i = 0; i < clickLen && start + i < buf.Length; i++)
            {
                y += lp * ((rand.Next() * 2 - 1) - y);
                y2 += lp * (y - y2);
                buf[start + i] += (float)(y2 * 2 * m.ClickA * hard * (1 - (double)i / clickLen));
            }
            foreach (var md in modes)
            {
                double w = 2 * Math.PI * md.F / sr;
                double k = Math.Exp(-1 / (md.D * sr * (hard > 1 ? 0.85 : 1)));
                double phase = rand.Next() * Math.PI * 2;
                double env = md.A * hard * 0.5;
                for (int i = 0; i < len; i++)
                {
                    double att = i < 24 ? i / 24.0 : 1;
                    buf[start + i] += (float)(Math.Sin(w * i + phase) * env * att);
                    env *= k;
                    if (env < 1e-5) break;
                }
            }
        };

        static Writer Note(Material m, double freq, double t, double dur, double level = 0.35) => (buf, sr, rand) =>
        {
            int start = (int)(t * sr);
            int len = Math.Min(buf.Length - start, (int)(dur * sr));
            double[][] partials = m.Chime == Chime.Bell
                ? new[] { new[] { 1, 1, 1.4 }, new[] { 2.0, 0.5, 0.9 }, new[] { 2.76, 0.35, 0.6 }, new[] { 5.4, 0.12, 0.3 } }
                : m.Chime == Chime.Marimba
                    ? new[] { new[] { 1, 1, 0.55 }, new[] { 3.93, 0.28, 0.12 }, new[] { 9.2, 0.06, 0.04 } }
                    : new[] { new[] { 1, 1, 0.5 }, new[] { 2, 0.18, 0.25 } };
            foreach (var p in partials)
            {
                double w = 2 * Math.PI * freq * p[0] / sr;
                double k = Math.Exp(-1 / (p[2] * sr));
                double env = p[1] * level;
                for (int i = 0; i < len; i++)
                {
                    double att = i < 60 ? i / 60.0 : 1;
                    double fade = i > len - 200 ? (len - i) / 200.0 : 1;
                    buf[start + i] += (float)(Math.Sin(w * i) * env * att * fade);
                    env *= k;
                }
            }
        };

        const double C5 = 261.63, E5 = 329.63, G5 = 392.0, C6 = 523.25, A4 = 220, F4 = 174.61, D5 = 293.66, B4 = 246.94;

        static (double len, Writer[] parts) Recipe(SoundName n, Material m)
        {
            switch (n)
            {
                case SoundName.Select: return (0.1, new[] { Impact(m, 0, 1.35, 0.25) });
                case SoundName.Move: return (0.35, new[] { Impact(m, 0, 1, 1) });
                case SoundName.MoveOpponent: return (0.35, new[] { Impact(m, 0, 0.9, 0.9) });
                case SoundName.Capture: return (0.4, new[] { Impact(m, 0, 1.25, 0.55), Impact(m, 0.045, 0.96, 1.45) });
                case SoundName.Castle: return (0.45, new[] { Impact(m, 0, 1, 0.95), Impact(m, 0.1, 1.08, 0.85) });
                case SoundName.Check: return (0.6, new[] { Impact(m, 0, 1, 1.1), Note(m, E5, 0.03, 0.5, 0.22), Note(m, B4 * 2, 0.03, 0.45, 0.12) });
                case SoundName.Promote: return (0.9, new[] { Impact(m, 0, 1, 1), Note(m, C5, 0.06, 0.5, 0.22), Note(m, G5, 0.18, 0.7, 0.24) });
                case SoundName.Illegal: return (0.32, new[] { Impact(m, 0, 0.55, 0.55), Impact(m, 0.085, 0.5, 0.45) });
                case SoundName.GameStart: return (0.9, new[] { Note(m, G5, 0, 0.5, 0.2), Note(m, C6, 0.13, 0.75, 0.22) });
                case SoundName.Victory: return (1.6, new[] { Note(m, C5, 0, 0.5), Note(m, E5, 0.15, 0.5), Note(m, G5, 0.3, 0.5), Note(m, C6, 0.45, 1.1, 0.4) });
                case SoundName.Defeat: return (1.6, new[] { Note(m, A4, 0, 0.6), Note(m, F4, 0.25, 0.6), Note(m, D5 / 2, 0.5, 1.0, 0.35) });
                default: return (1.2, new[] { Note(m, G5 / 2 * 1.5, 0, 0.6), Note(m, G5 / 2 * 1.5, 0.3, 0.8) });
            }
        }

        static readonly string[] JsNames = { "select", "move", "moveOpponent", "capture", "castle", "check", "promote", "illegal", "gameStart", "victory", "defeat", "draw" };
        static readonly string[] PackNames = { "wood", "marble", "felt" };

        public static bool IsMusical(SoundName n) => n == SoundName.Victory || n == SoundName.Defeat || n == SoundName.Draw || n == SoundName.GameStart;

        /// <summary>All variants of one event for a pack, as mono samples in -1..1.</summary>
        public static List<float[]> Render(SoundPack pack, SoundName name, int sampleRate)
        {
            var m = Materials[pack];
            var outList = new List<float[]>();
            int count = IsMusical(name) ? 1 : Variants;
            string jsName = JsNames[(int)name], packName = PackNames[(int)pack];
            for (int v = 0; v < count; v++)
            {
                var (len, parts) = Recipe(name, m);
                var buf = new float[(int)Math.Ceiling(len * sampleRate)];
                var rand = new Rng((uint)(1 + v * 7919 + jsName.Length * 131 + packName.Length * 17));
                foreach (var p in parts) p(buf, sampleRate, rand);
                double peak = 0;
                foreach (var s in buf) peak = Math.Max(peak, Math.Abs(s));
                double g = peak > 0 ? (0.7 / peak) * m.Gain * (name == SoundName.Select ? 0.35 : name == SoundName.Illegal ? 0.6 : 1) : 0;
                int tail = (int)(0.01 * sampleRate);
                for (int i = 0; i < buf.Length; i++)
                {
                    double x = buf[i] * g;
                    buf[i] = (float)(Math.Tanh(x) * (i > buf.Length - tail ? (double)(buf.Length - i) / tail : 1));
                }
                outList.Add(buf);
            }
            return outList;
        }
    }
}
