// The main menu's leaderboards as a Hall of Champions, built to the web game's (src/ui/hallOfChampions.ts and the
// "v31–v32 · The Hall of Champions" block of src/styles.css), on the worn cloth banner MenuDesk.Bay hangs:
//  · a kicker over the board's title and the diamond rule, sparks rising slowly over the cloth;
//  · the first three on a podium ("Kürsü"): medallions in gold (with the laurel, the crown and a slow ray of light),
//    silver and bronze, each holding the player's avatar (or the civilization's symbol on its colours) and a place
//    coin; under each the same three lines on one baseline – name, flag + civilization, score – and a single gold
//    thread under the three;
//  · places 4 to 10 on one even grid: rank · portrait · name · civilization flag · score (ranked: the rated games
//    under it), a gold thread between places, no plates;
//  · your own place is lit by a soft gold glow with a YOU tag, on both boards.
// The civilizations' colours are the user's palette: Turks red and white, Japan blue with red and white, Egypt gold,
// sand and turquoise, Rome matt black and metal grey. Animations off: no entrance, no light play, no sparks, no sway.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class MenuScreen
    {
        /// <summary>One place on a board (a champion on the podium or a plate in the list).</summary>
        class HallPlace
        {
            public bool Champ;
            public RectTransform Root;
            public CanvasGroup Group;
            public Image Ring, Ground, Pic, Flag, Lit, Tag;
            public Text Name, Meta, Score;
            public float Face;   // the portrait's diameter
            public float Lift;   // a plate's score moves up this much when the games line shows under it
        }

        class BoardCells
        {
            public bool Ranked;
            public HallPlace[] Places = new HallPlace[Boards.Rows];
            public Text Note, Me;
            public HallAnim Anim;
        }
        /// <summary>The ranked board, the achievement board, and (on phones) the enlarged copy of one while it is open.</summary>
        readonly BoardCells[] cells = new BoardCells[3];
        /// <summary>The last state painted ("loading", "ready", "offline"), for a board built later (the enlarged one).</summary>
        string boardState = "loading";

        struct CivInk { public Color C1, C2, Ground; }
        static CivInk Ink(string key) => key switch
        {
            "turkish" => new CivInk { C1 = Theme.Hex("#c01f33"), C2 = Theme.Hex("#f4eee2"), Ground = Theme.Hex("#a51a2c") },
            "japanese" => new CivInk { C1 = Theme.Hex("#22479e"), C2 = Theme.Hex("#d0182f"), Ground = Theme.Hex("#2a4f9e") },
            "egyptian" => new CivInk { C1 = Theme.Hex("#d9ab45"), C2 = Theme.Hex("#2aa89e"), Ground = Theme.Hex("#1d6f6a") },
            "roman" => new CivInk { C1 = Theme.Hex("#1d1e21"), C2 = Theme.Hex("#a3a9b1"), Ground = Theme.Hex("#2c2e33") },
            _ => new CivInk { C1 = Theme.Hex("#5a5148"), C2 = Theme.Hex("#8c8170"), Ground = Theme.Hex("#2a2622") },
        };

        // metals: highlight, body, shade, deep
        static readonly Color[][] Metals =
        {
            new[] { Theme.Hex("#fff1c4"), Theme.Hex("#f0c565"), Theme.Hex("#a8742c"), Theme.Hex("#5b3a12") },
            new[] { Theme.Hex("#ffffff"), Theme.Hex("#cfd6de"), Theme.Hex("#8a939d"), Theme.Hex("#3f464e") },
            new[] { Theme.Hex("#ffd7b0"), Theme.Hex("#d48a4e"), Theme.Hex("#91542a"), Theme.Hex("#4a2711") },
        };

        /// <summary>Builds the hall in `area` (W × H units); `u` is the web's --u (min(width / 46.8, height / 58) of the board).
        /// `cell` is the cell to fill (default: the ranked or achievement one); `type` scales the fixed-size lines.</summary>
        void BuildHall(RectTransform area, bool ranked, float W, float H, float u, int cell = -1, float type = 1)
        {
            var c = cells[cell < 0 ? (ranked ? 0 : 1) : cell] = new BoardCells { Ranked = ranked };
            var anim = c.Anim = area.gameObject.AddComponent<HallAnim>();

            // sparks drifting up over the cloth (under everything else)
            var sparks = Ui.Rect("Sparks", area);
            sparks.Fill(0, 40, 0, 0);
            for (int i = 0; i < 9; i++)
            {
                var m = Ui.Image(sparks, "Spark" + i, new Color(1, 0.84f, 0.55f, 0), Soft);
                float sz = 3 + (i * 7 % 4);
                m.rectTransform.Place(new Vector2(0.06f + 0.11f * i, 0), new Vector2(0.06f + 0.11f * i, 0), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(sz, sz));
                anim.Spark(m, 9 + (i * 5 % 7), i * 1.37f);
            }

            var body = area;
            var kicker = Ui.Label(body, "Kicker", Ui.Track(Lang.Upper(Lang.T("Hall of Champions")), 0.3f), Theme.Display, Mathf.RoundToInt(11 * type), new Color(0.94f, 0.84f, 0.63f, 0.88f), TextAnchor.MiddleCenter);
            kicker.horizontalOverflow = HorizontalWrapMode.Overflow;
            kicker.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 15 * type));
            Shade(kicker, 0.9f, 2);
            var title = Ui.Label(body, "Title", Ui.Track(Lang.Upper(Lang.T(ranked ? "Ranked" : "Achievement")), 0.22f), Theme.Display, Mathf.RoundToInt(23 * type), BoardGold, TextAnchor.MiddleCenter);
            title.horizontalOverflow = HorizontalWrapMode.Overflow;
            title.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -14 * type), new Vector2(0, 28 * type));
            Shade(title, 0.9f, 3);
            var glow = title.gameObject.AddComponent<Outline>();
            glow.effectColor = new Color(0.95f, 0.7f, 0.35f, 0.18f); glow.effectDistance = new Vector2(1.5f, -1.5f);
            var rule = Ui.Image(body, "Rule", Color.white, Theme.Gradient(false, 0, new Color(0.87f, 0.71f, 0.44f, 0), new Color(0.87f, 0.71f, 0.44f, 0.85f), new Color(0.87f, 0.71f, 0.44f, 0.85f), new Color(0.87f, 0.71f, 0.44f, 0)));
            rule.rectTransform.Place(new Vector2(0.21f, 1), new Vector2(0.79f, 1), new Vector2(0.5f, 0.5f), new Vector2(0, -47 * type), new Vector2(0, 1));
            var dia = Ui.Image(body, "Diamond", Theme.Hex("#ecc67e"), Diamond);
            dia.rectTransform.At(0, -47 * type, 8, 8, 0.5f, 1);
            dia.rectTransform.pivot = new Vector2(0.5f, 0.5f);

            // the podium: second, first, third from the left (1 : 1.16 : 1), one gold thread under the three
            float PodTop = 52 * type;
            float podH = Mathf.Min(15.4f * u, H * 0.46f);
            var podium = Ui.Rect("Podium", body);
            podium.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -PodTop), new Vector2(0, podH));
            var cols = Columns(podium, new[] { 1 / 3.16f, 1.16f / 3.16f, 1 / 3.16f }, u);
            int[] order = { 1, 0, 2 };
            for (int k = 0; k < 3; k++) c.Places[order[k]] = Champion(cols[k], order[k], u, anim);
            podium.SetAsLastSibling();
            Thread(podium, 0.06f, 0.55f);

            // places 4 to 10
            // (the last line under the places is kept for the player's own place)
            float meH = Mathf.Max(18, 2.3f * u);
            float listTop = PodTop + podH + 0.8f * u, rowH = Mathf.Min(3.6f * u, (H - listTop - meH) / (Boards.Rows - 3));
            for (int r = 3; r < Boards.Rows; r++)
            {
                var slot = Ui.Rect("Place" + (r + 1), body);
                slot.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -listTop - (r - 3) * rowH), new Vector2(0, rowH));
                c.Places[r] = Plate(slot, r, W, rowH, u, anim);
            }

            // the status note is stitched straight onto the cloth over the ghost places
            var note = Ui.Label(body, "Note", "", Theme.Name, Mathf.RoundToInt(15 * type), new Color(0.93f, 0.87f, 0.73f, 0.92f), TextAnchor.MiddleCenter, FontStyle.Italic);
            note.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 0.5f), new Vector2(0, -listTop - 2.5f * rowH), new Vector2(-24, 44 * type));
            Shade(note, 0.95f, 2);
            c.Note = note;

            // your own place below the ten ("Your place: 33 of 40 · 1097 MMR"), or how to get onto this board
            var mine = Ui.Label(body, "Me", "", Theme.Name, Mathf.RoundToInt(14 * type), Theme.Hex("#ffe3a0"), TextAnchor.MiddleCenter, FontStyle.Bold);
            mine.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -listTop - (Boards.Rows - 3) * rowH - 0.25f * u), new Vector2(-12, meH));
            Fit(mine, Mathf.RoundToInt(9 * type));
            Shade(mine, 0.9f, 2);
            c.Me = mine;
        }

        /// <summary>A gold hairline along the bottom of `rt`, fading at both ends (`inset` of the width on each side).</summary>
        static void Thread(RectTransform rt, float inset, float alpha)
        {
            var g = new Color(0.84f, 0.66f, 0.35f, alpha);
            var line = Ui.Image(rt, "Thread", Color.white, Theme.Gradient(false, 0, new Color(g.r, g.g, g.b, 0), g, g, new Color(g.r, g.g, g.b, 0)));
            line.rectTransform.Place(new Vector2(inset, 0), new Vector2(1 - inset, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 1));
            line.raycastTarget = false;
        }

        /// <summary>A champion: medallion (halo, laurel and crown for the first) over the plaque – name, flag + civilization, score –
        /// on the podium's common baseline; the first stands higher only by its medal.</summary>
        HallPlace Champion(RectTransform col, int place, float u, HallAnim anim)
        {
            var metal = Metals[place];
            bool first = place == 0;
            float medal = (first ? 5.6f : 4.4f) * u;
            var root = Ui.Rect("Champion" + (place + 1), col);
            root.Fill();
            var group = root.gameObject.AddComponent<CanvasGroup>();
            group.blocksRaycasts = false;
            var p = new HallPlace { Champ = true, Root = root, Group = group };

            // the plaque, from the baseline up: score, flag + civilization, name
            float y = 0.9f * u, scoreH = Mathf.Max(15, 1.75f * u), civH = Mathf.Max(13, 1.3f * u), nameH = Mathf.Max(15, 1.5f * u), gap = 0.32f * u;
            var score = Ui.Label(root, "Score", "", Theme.Display, Mathf.RoundToInt(Mathf.Max(12, 1.45f * u)), metal[0], TextAnchor.MiddleCenter);
            score.horizontalOverflow = HorizontalWrapMode.Overflow;
            score.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, y), new Vector2(0, scoreH));
            Shade(score, 0.9f, 3);
            p.Score = score;
            y += scoreH + gap;
            var meta = Ui.Label(root, "Civ", "", Theme.Name, Mathf.RoundToInt(Mathf.Max(9, 0.9f * u)), new Color(0.91f, 0.86f, 0.77f, 0.9f), TextAnchor.MiddleCenter);
            meta.horizontalOverflow = HorizontalWrapMode.Overflow;
            meta.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0.75f * civH, y), new Vector2(0, civH));
            Shade(meta, 0.9f, 2);
            p.Meta = meta;
            var flag = Ui.Picture(root, "Flag", null);
            flag.rectTransform.Place(new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0.5f, 0.5f), new Vector2(0, y + civH / 2), new Vector2(civH, civH));
            flag.enabled = false;
            p.Flag = flag;
            y += civH + gap;
            var name = Ui.Label(root, "Name", "", Theme.Name, Mathf.RoundToInt(Mathf.Max(11, 1.25f * u)), WIvory, TextAnchor.MiddleCenter, FontStyle.Bold);
            Fit(name, 10);
            name.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, y), new Vector2(-4, nameH));
            Shade(name, 0.95f, 2);
            p.Name = name;
            y += nameH + 1.1f * u + (first ? 0.9f * u : 0);

            // the medallion
            float my = y + medal / 2;
            var m = Ui.Rect("Medal", root);
            m.Place(new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0.5f, 0.5f), new Vector2(0, my), new Vector2(medal, medal));
            var halo = Ui.Image(m, "Halo", new Color(metal[1].r, metal[1].g, metal[1].b, first ? 0.5f : 0.32f), Soft);
            halo.rectTransform.At(0, 0, medal * (first ? 1.9f : 1.5f), medal * (first ? 1.9f : 1.5f));
            anim.Pulse(halo, first ? 0.36f : 0.22f, first ? 0.55f : 0.34f, 4.2f + place);
            if (first)
            {
                var rays = Ui.Image(m, "Rays", new Color(1, 0.86f, 0.55f, 0.5f), Star);
                rays.rectTransform.At(0, 0, medal * 1.9f, medal * 1.9f);
                anim.Spin(rays.rectTransform, 48);
                var wreath = Ui.Picture(m, "Laurel", Theme.Art("Ui/laurel-ring"));
                wreath.rectTransform.At(0, -2, medal * 1.3f, medal * 1.3f);
            }
            var drop = Ui.Image(m, "Shadow", new Color(0, 0, 0, 0.6f), Soft);
            drop.rectTransform.At(0, -4, medal * 1.1f, medal * 1.1f);
            var ring = Ui.Image(m, "Ring", Color.white, MetalRing(place));
            ring.rectTransform.Fill();
            p.Ring = ring;
            FaceInto(p, ring.rectTransform, medal, medal * 0.13f);
            if (first)
            {
                var crown = Ui.Picture(m, "Crown", Theme.Art("Ui/crown"));
                float ch = medal * 0.46f;
                crown.rectTransform.Place(new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 0), new Vector2(0, -ch * 0.22f), new Vector2(ch * 0.75f, ch));
                anim.Bob(crown.rectTransform, 2.2f, 3.4f);
            }
            // the place coin at the medallion's foot
            float coinD = (first ? 2.2f : 1.9f) * u;
            var coin = Ui.Image(m, "Coin", Color.white, MetalRing(place, true));
            coin.rectTransform.Place(new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0.5f, 0.5f), new Vector2(0, medal * 0.04f), new Vector2(coinD, coinD));
            var cn = Ui.Label(coin.transform, "Place", (place + 1).ToString(), Theme.Display, Mathf.RoundToInt(Mathf.Max(9, (first ? 1.1f : 1f) * u)), Color.Lerp(metal[3], Color.black, 0.3f), TextAnchor.MiddleCenter);
            cn.rectTransform.Fill(0, 0, 0, 1);

            // your own place
            var tag = Ui.Image(root, "You", Color.white, Theme.Gradient(true, 4, Theme.Hex("#ffe3a1"), Theme.Hex("#c99a4e")));
            tag.rectTransform.Place(new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0, 0.5f), new Vector2(medal * 0.42f, my + medal * 0.36f), new Vector2(34, 15));
            var tt = Ui.Label(tag.transform, "Label", Ui.Track(Lang.Upper(Lang.T("You")), 0.12f), Theme.Display, 10, PlateInk, TextAnchor.MiddleCenter);
            tt.horizontalOverflow = HorizontalWrapMode.Overflow;
            tt.rectTransform.Fill();
            tag.enabled = false; tt.enabled = false;
            p.Tag = tag;
            return p;
        }

        /// <summary>A place from 4 on, on the web's grid: rank 2u · portrait 3u · name (the rest) · flag max(18, 2.4u) ·
        /// score max(62, 5.2u), gaps max(9, 1.3u), 1u in from both sides; a gold thread under it (not under the last).</summary>
        HallPlace Plate(RectTransform slot, int r, float W, float h, float u, HallAnim anim)
        {
            var group = slot.gameObject.AddComponent<CanvasGroup>();
            group.blocksRaycasts = false;
            var p = new HallPlace { Root = slot, Group = group };
            var lit = Ui.Image(slot, "Lit", new Color(1, 0.78f, 0.43f, 0.3f), Soft);
            lit.rectTransform.Place(new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(W * 1.1f, h * 1.9f));
            lit.enabled = false;
            p.Lit = lit;
            anim.Pulse(lit, 0.24f, 0.34f, 3.6f);
            if (r < Boards.Rows - 1) Thread(slot, 0.04f, 0.42f);

            float pad = u, gap = Mathf.Max(9, 1.3f * u), rankW = 2 * u, avW = 3 * u, civW = Mathf.Max(18, 2.4f * u), scoreW = Mathf.Max(62, 5.2f * u);
            float x = pad;
            var rank = Ui.Label(slot, "Rank", (r + 1).ToString(), Theme.Display, Mathf.RoundToInt(Mathf.Max(10, 1.15f * u)), new Color(0.93f, 0.81f, 0.57f, 0.95f), TextAnchor.MiddleRight);
            rank.horizontalOverflow = HorizontalWrapMode.Overflow;
            rank.rectTransform.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), new Vector2(x, 0), new Vector2(rankW, 0));
            Shade(rank, 0.9f, 2);
            x += rankW + gap;
            float av = Mathf.Min(h * 0.8f, avW);
            var ring = Ui.Image(slot, "Avatar", Color.white, Theme.Circle);
            ring.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(x + avW / 2, 0), new Vector2(av, av));
            p.Ring = ring;
            FaceInto(p, ring.rectTransform, av, Mathf.Max(1.5f, 0.24f * u));
            x += avW + gap;
            float right = pad + scoreW + gap + civW + gap;
            var name = Ui.Label(slot, "Name", "", Theme.Name, Mathf.RoundToInt(Mathf.Max(11, 1.3f * u)), Theme.Hex("#f3e7cf"), TextAnchor.MiddleLeft, FontStyle.Bold);
            Fit(name, 10);
            name.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 1), new Vector2(0, 0.5f), new Vector2(x, 0), new Vector2(-x - right, 0));
            Shade(name, 0.95f, 2);
            p.Name = name;
            var tag = Ui.Image(slot, "You", Color.white, Theme.Gradient(true, 3, Theme.Hex("#ffe3a1"), Theme.Hex("#c99a4e")));
            tag.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(x, 0), new Vector2(32, 14));
            var tt = Ui.Label(tag.transform, "Label", Ui.Track(Lang.Upper(Lang.T("You")), 0.12f), Theme.Display, 9, PlateInk, TextAnchor.MiddleCenter);
            tt.horizontalOverflow = HorizontalWrapMode.Overflow;
            tt.rectTransform.Fill();
            tag.enabled = false; tt.enabled = false;
            p.Tag = tag;
            float fl = Mathf.Min(1.7f * u, h * 0.6f);
            var flag = Ui.Picture(slot, "Flag", null);
            flag.rectTransform.Place(new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-pad - scoreW - gap - civW / 2, 0), new Vector2(fl, fl));
            flag.enabled = false;
            p.Flag = flag;
            var score = Ui.Label(slot, "Score", "", Theme.Display, Mathf.RoundToInt(Mathf.Max(11, 1.45f * u)), Theme.Hex("#f6e2b4"), TextAnchor.MiddleRight);
            score.horizontalOverflow = HorizontalWrapMode.Overflow;
            score.rectTransform.Place(new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(-pad, 0), new Vector2(scoreW + 20, Mathf.Max(14, 1.6f * u)));
            Shade(score, 0.9f, 2);
            p.Score = score;
            p.Lift = 0.45f * u;
            var games = Ui.Label(slot, "Games", "", Theme.Name, Mathf.RoundToInt(Mathf.Max(8, 0.78f * u)), new Color(0.89f, 0.81f, 0.67f, 0.8f), TextAnchor.MiddleRight);
            games.horizontalOverflow = HorizontalWrapMode.Overflow;
            games.rectTransform.Place(new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(-pad, -0.75f * u), new Vector2(scoreW + 20, Mathf.Max(10, u)));
            Shade(games, 0.9f, 2);
            p.Meta = games;
            return p;
        }

        /// <summary>The portrait inside a ring: the civilization's ground, then the avatar (or the symbol) masked to a circle.</summary>
        static void FaceInto(HallPlace p, RectTransform ring, float size, float inset)
        {
            p.Face = size - 2 * inset;
            var ground = Ui.Image(ring, "Ground", Theme.Hex("#2a2622"), Theme.Circle);
            ground.rectTransform.Fill(inset, inset, inset, inset);
            ground.gameObject.AddComponent<Mask>().showMaskGraphic = true;
            p.Ground = ground;
            var pic = Ui.Picture(ground.transform, "Pic", null);
            pic.rectTransform.Fill();
            pic.enabled = false;
            p.Pic = pic;
            var shade = Ui.Image(ground.transform, "Shade", Color.white, Vignette);
            shade.rectTransform.Fill();
        }

        static void Fit(Text t, int min)
        {
            t.horizontalOverflow = HorizontalWrapMode.Wrap; t.verticalOverflow = VerticalWrapMode.Truncate;
            t.resizeTextForBestFit = true; t.resizeTextMinSize = min; t.resizeTextMaxSize = t.fontSize;
        }

        /// <summary>Fills the places (the server's order, ten at most). Loading dims them; empty seats stay as ghosts.</summary>
        void PaintBoards(string state)
        {
            var me = Store.Profile;
            boardState = state;
            for (int slot = 0; slot < cells.Length; slot++)
            {
                var c = cells[slot];
                if (c == null || c.Note == null) continue;   // not built, or its window was closed
                int k = c.Ranked ? 0 : 1;
                var rows = boards == null ? new List<BoardRow>() : k == 0 ? boards.Ranked : boards.Achievement;
                string unit = Lang.T(k == 0 ? "MMR" : "Pts");
                for (int r = 0; r < Boards.Rows; r++)
                {
                    var p = c.Places[r];
                    var row = r < rows.Count ? rows[r] : null;
                    var civ = row == null ? null : System.Array.Find(Catalog.Civs, d => d.Key == row.Civ);
                    var ink = Ink(civ?.Key);
                    p.Name.text = row == null ? "" : Clean(row.Name);
                    string num = row == null ? "" : row.Score.ToString(System.Globalization.CultureInfo.InvariantCulture);
                    p.Score.text = row == null ? "" : $"{num} <size={Mathf.Max(8, p.Score.fontSize * 0.5f):0}><color=#e2c896>{unit}</color></size>";
                    p.Flag.sprite = civ == null ? null : Theme.Emblem(civ.Id);
                    p.Flag.enabled = civ != null;
                    string civName = civ == null ? "" : Lang.T(civ.Name);
                    if (p.Champ)
                    {
                        p.Meta.text = civName;
                        float fw = p.Flag.rectTransform.sizeDelta.x;
                        p.Flag.rectTransform.anchoredPosition = new Vector2(0.75f * fw - p.Meta.preferredWidth / 2 - fw * 0.5f - 4, p.Flag.rectTransform.anchoredPosition.y);
                    }
                    else
                    {
                        // ranked: the rated games under the score; the score moves up to make room
                        p.Meta.text = row == null || k != 0 || row.Games < 0 ? "" : row.Games == 1 ? Lang.T("1 game") : Lang.F("{0} games", row.Games);
                        p.Score.rectTransform.anchoredPosition = new Vector2(p.Score.rectTransform.anchoredPosition.x, p.Meta.text.Length > 0 ? p.Lift : 0);
                    }

                    // the portrait: the avatar the row carries (yours from the profile), else the symbol on the civilization's colours
                    Sprite face = null; bool avatar = false;
                    if (civ != null)
                    {
                        string a = row.Avatar;
                        if (a == null && row.You && me != null && me.avatar > 0 && me.Civ == civ.Id) a = civ.Key + "-" + me.avatar;
                        if (a != null && a.StartsWith(civ.Key + "-") && int.TryParse(a.Substring(civ.Key.Length + 1), out int n) && n >= 1 && n <= 9)
                        {
                            face = Theme.Art($"Avatars/{civ.Key}/avatar-{n}");
                            avatar = face != null;
                        }
                        if (face == null) face = Theme.Art($"Civ/{civ.Key}/symbol") ?? Theme.Emblem(civ.Id);
                    }
                    p.Pic.sprite = face;
                    p.Pic.enabled = face != null;
                    p.Pic.preserveAspect = !avatar;
                    float pad = avatar ? 0 : p.Face * 0.18f;
                    p.Pic.rectTransform.Fill(pad, pad, pad, pad);
                    p.Ground.color = row == null ? new Color(0.1f, 0.09f, 0.08f, 0.9f) : ink.Ground;
                    if (!p.Champ)
                    {
                        p.Ring.color = row == null ? new Color(0.5f, 0.42f, 0.3f, 0.5f) : Color.Lerp(ink.C2, ink.C1, 0.35f);
                        p.Lit.enabled = row != null && row.You;
                        // the YOU tag right after the name
                        float nx = p.Name.rectTransform.anchoredPosition.x, room = p.Name.rectTransform.rect.width;
                        p.Tag.rectTransform.anchoredPosition = new Vector2(nx + Mathf.Min(p.Name.preferredWidth, room) + 6, 0);
                    }
                    p.Tag.enabled = row != null && row.You;
                    p.Tag.GetComponentInChildren<Text>().enabled = p.Tag.enabled;
                    c.Anim.Target(p.Group, row == null ? (p.Champ ? 0.42f : 0.3f) : state == "loading" ? 0.5f : 1f);
                }
                c.Note.text = rows.Count > 0 ? "" : Lang.T(state == "loading" ? "Loading the leaderboard…" : state == "offline" ? "The leaderboard cannot be reached right now." : "No players on this board yet.");
                PaintStanding(c, k, rows, unit);
                if (rows.Count > 0) c.Anim.Reveal(System.Array.ConvertAll(c.Places, x => (x.Root, x.Group)));
            }
        }

        /// <summary>The line under the places: your rank when it is below the ten shown, a hint when you have a session
        /// but no place on this board yet, nothing otherwise (web: paintStanding).</summary>
        static void PaintStanding(BoardCells c, int k, List<BoardRow> rows, string unit)
        {
            if (c.Me == null) return;
            string text = "";
            bool listed = rows.Exists(r => r.You);
            var mine = boards == null || !boards.HasMe ? null : k == 0 ? boards.MeRanked : boards.MeAchievement;
            if (mine != null && !listed && mine.Rank > Boards.Rows)
                text = Lang.F("Your place: {0} of {1} · {2}", mine.Rank, mine.Of, $"{mine.Score} {unit}");
            else if (boards != null && boards.HasMe && mine == null && !listed)
                text = Lang.T(k == 0 ? "Play a ranked game to take your place here." : "Earn achievements to take your place here.");
            c.Me.text = text;
            c.Me.fontStyle = mine == null ? FontStyle.Italic : FontStyle.Bold;
            c.Me.color = mine == null ? new Color(0.93f, 0.85f, 0.71f, 0.85f) : Theme.Hex("#ffe3a0");
        }

        // ───────── drawn art ─────────
        static readonly Sprite[] rings = new Sprite[6];
        static Sprite softSprite, vignetteSprite;

        /// <summary>A bevelled metal ring lit from the top left (a coin: filled to the middle).</summary>
        static Sprite MetalRing(int metal, bool coin = false)
        {
            int key = metal + (coin ? 3 : 0);
            if (rings[key] != null) return rings[key];
            var m = Metals[metal];
            const int N = 128;
            float inner = coin ? 0 : 0.8f;
            return rings[key] = Draw(N, N, (x, y) =>
            {
                float dx = (x - N / 2f) / (N / 2f), dy = (y - N / 2f) / (N / 2f), d = Mathf.Sqrt(dx * dx + dy * dy);
                float edge = Mathf.Clamp01((1 - d) * N / 2f), hole = coin ? 1 : Mathf.Clamp01((d - inner) * N / 2f);
                float a = Mathf.Min(edge, hole);
                if (a <= 0) return new Color(0, 0, 0, 0);
                float band = coin ? d : (d - inner) / (1 - inner);
                float bevel = Mathf.Sin(Mathf.Clamp01(band) * Mathf.PI);
                // light from the top left (y grows downward in Draw)
                float light = 0.5f + 0.5f * ((-dx - dy) / Mathf.Max(0.001f, d) * 0.7071f);
                if (coin) light = 0.5f + 0.5f * (-dx - dy) * 0.7071f;
                float t = Mathf.Clamp01(0.18f + 0.6f * light * (coin ? 1 : bevel) + 0.22f * bevel);
                var col = t < 0.33f ? Color.Lerp(m[3], m[2], t / 0.33f) : t < 0.7f ? Color.Lerp(m[2], m[1], (t - 0.33f) / 0.37f) : Color.Lerp(m[1], m[0], (t - 0.7f) / 0.3f);
                if (!coin && Mathf.Abs(band - 0.5f) < 0.06f) col = Color.Lerp(col, m[3], 0.35f);   // the groove
                if (band < 0.08f || band > 0.94f) col = Color.Lerp(col, m[3], 0.5f);                 // dark rims
                col.a = a;
                return col;
            });
        }

        /// <summary>A soft round glow (halos, sparks, shadows).</summary>
        static Sprite Soft => softSprite != null ? softSprite : softSprite = Draw(64, 64, (x, y) =>
        {
            float dx = (x - 32) / 32, dy = (y - 32) / 32, d = Mathf.Sqrt(dx * dx + dy * dy);
            float a = Mathf.Clamp01(1 - d);
            return new Color(1, 1, 1, a * a);
        }, 100, default, 1);

        /// <summary>The portrait's inner shadow: clear in the middle, dark at the rim.</summary>
        static Sprite Vignette => vignetteSprite != null ? vignetteSprite : vignetteSprite = Draw(64, 64, (x, y) =>
        {
            float dx = (x - 32) / 32, dy = (y - 32) / 32, d = Mathf.Sqrt(dx * dx + dy * dy);
            return new Color(0, 0, 0, 0.55f * Mathf.Clamp01((d - 0.62f) / 0.38f));
        }, 100, default, 1);
    }

    /// <summary>The hall's light play: the podium rises (third, second, first) and the plates slide in once, halos breathe,
    /// the first's rays turn, the crown bobs, sparks drift up. With animations off everything stands still at its end state.</summary>
    public class HallAnim : MonoBehaviour
    {
        readonly List<(Graphic g, float lo, float hi, float period)> pulses = new List<(Graphic, float, float, float)>();
        readonly List<(RectTransform rt, float period)> spins = new List<(RectTransform, float)>();
        readonly List<(RectTransform rt, float amp, float period, Vector2 home)> bobs = new List<(RectTransform, float, float, Vector2)>();
        readonly List<(Image img, float period, float phase)> sparks = new List<(Image, float, float)>();
        readonly Dictionary<CanvasGroup, float> targets = new Dictionary<CanvasGroup, float>();
        readonly List<(RectTransform rt, CanvasGroup g, float delay, Vector2 home)> entrance = new List<(RectTransform, CanvasGroup, float, Vector2)>();
        bool revealed;
        float revealAt = -1;

        public void Pulse(Graphic g, float lo, float hi, float period) => pulses.Add((g, lo, hi, period));
        public void Spin(RectTransform rt, float period) => spins.Add((rt, period));
        public void Bob(RectTransform rt, float amp, float period) => bobs.Add((rt, amp, period, rt.anchoredPosition));
        public void Spark(Image img, float period, float phase) => sparks.Add((img, period, phase));
        public void Target(CanvasGroup g, float alpha) { targets[g] = alpha; if (revealAt < 0 || !Store.Settings.animations) g.alpha = alpha; }

        /// <summary>Plays the entrance the first time the board has rows.</summary>
        public void Reveal((RectTransform root, CanvasGroup group)[] places)
        {
            if (revealed) return;
            revealed = true;
            if (!Store.Settings.animations) return;
            for (int i = 0; i < places.Length; i++)
            {
                var (root, g) = places[i];
                // third, second, first rise; then the plates slide in one after another
                float delay = i < 3 ? 0.12f + (2 - i) * 0.14f : 0.55f + (i - 3) * 0.06f;
                entrance.Add((root, g, delay, root.anchoredPosition));
                g.alpha = 0;
            }
            revealAt = Time.unscaledTime;
            Boot.KeepAwake(2f);
        }

        void Update()
        {
            bool on = Store.Settings.animations;
            float now = Time.unscaledTime;
            if (revealAt >= 0)
            {
                bool done = true;
                foreach (var (rt, g, delay, home) in entrance)
                {
                    float k = on ? Mathf.Clamp01((now - revealAt - delay) / 0.6f) : 1;
                    if (k < 1) done = false;
                    float e = 1 - (1 - k) * (1 - k) * (1 - k);
                    bool champ = rt.name.StartsWith("Champion");
                    rt.anchoredPosition = home + (champ ? new Vector2(0, -22) : new Vector2(-18, 0)) * (1 - e);
                    g.alpha = (targets.TryGetValue(g, out var a) ? a : 1) * e;
                }
                if (done) { revealAt = -1; foreach (var (rt, _, _, home) in entrance) rt.anchoredPosition = home; entrance.Clear(); }
            }
            else foreach (var kv in targets) if (!Mathf.Approximately(kv.Key.alpha, kv.Value)) kv.Key.alpha = Mathf.MoveTowards(kv.Key.alpha, kv.Value, Time.unscaledDeltaTime * 3);

            foreach (var (g, lo, hi, period) in pulses)
            {
                if (!g.enabled) continue;
                var c = g.color;
                c.a = on ? Mathf.Lerp(lo, hi, 0.5f + 0.5f * Mathf.Sin(now * Mathf.PI * 2 / period)) : (lo + hi) / 2;
                g.color = c;
            }
            foreach (var (rt, period) in spins) rt.localEulerAngles = new Vector3(0, 0, on ? -now * 360 / period % 360 : 0);
            foreach (var (rt, amp, period, home) in bobs) rt.anchoredPosition = home + new Vector2(0, on ? amp * Mathf.Sin(now * Mathf.PI * 2 / period) : 0);
            var area = (RectTransform)transform;
            float h = area.rect.height;
            foreach (var (img, period, phase) in sparks)
            {
                if (!on) { if (img.color.a != 0) img.color = new Color(img.color.r, img.color.g, img.color.b, 0); continue; }
                float t = (now + phase * period / 9) / period % 1;
                img.rectTransform.anchoredPosition = new Vector2(Mathf.Sin((now + phase) * 0.7f) * 8, t * h * 0.85f);
                var c = img.color;
                c.a = 0.55f * Mathf.Sin(t * Mathf.PI);
                img.color = c;
            }
        }
    }

    /// <summary>The banner's sway (web: hc-sway, 5.5 s back and forth): the cloth leans ±0.45° from its top edge, the top
    /// stays put. Still with animations off.</summary>
    public class ClothSway : BaseMeshEffect
    {
        float lean;

        void Update()
        {
            float target = Store.Settings.animations ? Mathf.Tan(0.45f * Mathf.Deg2Rad) * Mathf.Sin(Time.unscaledTime * Mathf.PI / 5.5f) : 0;
            if (Mathf.Abs(target - lean) < 1e-5f) return;
            lean = target;
            graphic.SetVerticesDirty();
        }

        public override void ModifyMesh(VertexHelper vh)
        {
            if (!IsActive() || lean == 0) return;
            var top = ((RectTransform)transform).rect.yMax;
            var v = new UIVertex();
            for (int i = 0; i < vh.currentVertCount; i++)
            {
                vh.PopulateUIVertex(ref v, i);
                v.position.x += (top - v.position.y) * lean;
                vh.SetUIVertex(v, i);
            }
        }
    }
}
