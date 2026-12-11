// The main menu's leaderboards as a Hall of Champions, built to the web game's (src/ui/hallOfChampions.ts and the
// "v31 · The Hall of Champions" block of src/styles.css):
//  · a kicker over the board's title and the diamond rule, a soft beam from the keystone, sparks rising slowly;
//  · the first three on a podium: medallions in gold (with the laurel, the crown and a slow ray of light), silver and
//    bronze, each holding the player's avatar (or the civilization's symbol on its colours), a place coin, the name,
//    flag and civilization, the score, standing on stepped plinths marked I, II, III;
//  · places 4 to 10 as plates with the civilization's two-colour edge, the rank, a small portrait, the name, the flag
//    with the civilization (ranked: the rated games) and the score;
//  · your own place is lit in gold with a YOU tag, on both boards.
// The civilizations' colours are the user's palette: Turks red and white, Japan blue with red and white, Egypt gold,
// sand and turquoise, Rome matt black and metal grey. Animations off: no entrance, no light play, no sparks.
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
            public Image Ring, Ground, Pic, Flag, Edge1, Edge2, Lit, Tag;
            public Text Name, Meta, Score;
            public float Face;   // the portrait's diameter
        }

        class BoardCells
        {
            public bool Ranked;
            public HallPlace[] Places = new HallPlace[Boards.Rows];
            public Text Note;
            public HallAnim Anim;
        }
        readonly BoardCells[] cells = new BoardCells[2];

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

        void BuildHall(RectTransform niche, bool ranked, float nicheW)
        {
            var c = cells[ranked ? 0 : 1] = new BoardCells { Ranked = ranked };
            var anim = c.Anim = niche.gameObject.AddComponent<HallAnim>();

            // atmosphere: a warm beam from the keystone and sparks drifting up (under everything else)
            var beam = Ui.Image(niche, "Beam", new Color(1, 0.82f, 0.5f, 0.2f), Soft);
            beam.rectTransform.Place(new Vector2(0.18f, 0.1f), new Vector2(0.82f, 1.45f), new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);
            var sparks = Ui.Rect("Sparks", niche);
            sparks.Fill(10, 40, 10, 6);
            for (int i = 0; i < 9; i++)
            {
                var m = Ui.Image(sparks, "Spark" + i, new Color(1, 0.84f, 0.55f, 0), Soft);
                float sz = 3 + (i * 7 % 4);
                m.rectTransform.Place(new Vector2(0.06f + 0.11f * i, 0), new Vector2(0.06f + 0.11f * i, 0), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(sz, sz));
                anim.Spark(m, 9 + (i * 5 % 7), i * 1.37f);
            }

            var body = Ui.Rect("Hall", niche);
            body.Fill(21, 62 * 0.42f, 21, 8);
            float W = nicheW - 42, H = BayH - 23 - 62 * 0.42f - 8;

            var kicker = Ui.Label(body, "Kicker", Ui.Track(Lang.Upper(Lang.T("Hall of Champions")), 0.3f), Theme.Display, 11, new Color(0.89f, 0.76f, 0.53f, 0.78f), TextAnchor.MiddleCenter);
            kicker.horizontalOverflow = HorizontalWrapMode.Overflow;
            kicker.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 15));
            Shade(kicker, 0.8f, 2);
            var title = Ui.Label(body, "Title", Ui.Track(Lang.Upper(Lang.T(ranked ? "Ranked" : "Achievement")), 0.22f), Theme.Display, 23, BoardGold, TextAnchor.MiddleCenter);
            title.horizontalOverflow = HorizontalWrapMode.Overflow;
            title.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -14), new Vector2(0, 28));
            Shade(title, 0.85f, 3);
            var glow = title.gameObject.AddComponent<Outline>();
            glow.effectColor = new Color(0.95f, 0.7f, 0.35f, 0.18f); glow.effectDistance = new Vector2(1.5f, -1.5f);
            var rule = Ui.Image(body, "Rule", Color.white, Theme.Gradient(false, 0, new Color(0.87f, 0.71f, 0.44f, 0), new Color(0.87f, 0.71f, 0.44f, 0.85f), new Color(0.87f, 0.71f, 0.44f, 0.85f), new Color(0.87f, 0.71f, 0.44f, 0)));
            rule.rectTransform.Place(new Vector2(0.21f, 1), new Vector2(0.79f, 1), new Vector2(0.5f, 0.5f), new Vector2(0, -47), new Vector2(0, 1));
            var dia = Ui.Image(body, "Diamond", Theme.Hex("#ecc67e"), Diamond);
            dia.rectTransform.At(0, -47, 8, 8, 0.5f, 1);
            dia.rectTransform.pivot = new Vector2(0.5f, 0.5f);

            // the podium: second, first, third from the left (1 : 1.16 : 1)
            const float PodTop = 56;
            float podH = Mathf.Min(220, H * 0.43f);
            var podium = Ui.Rect("Podium", body);
            podium.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -PodTop), new Vector2(0, podH));
            var cols = Columns(podium, new[] { 1 / 3.16f, 1.16f / 3.16f, 1 / 3.16f }, 0);
            int[] order = { 1, 0, 2 };
            for (int k = 0; k < 3; k++) c.Places[order[k]] = Champion(cols[k], order[k], podH, anim);

            // places 4 to 10
            float listTop = PodTop + podH + 8, rowH = (H - listTop) / (Boards.Rows - 3);
            for (int r = 3; r < Boards.Rows; r++)
            {
                var slot = Ui.Rect("Place" + (r + 1), body);
                slot.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -listTop - (r - 3) * rowH), new Vector2(0, rowH - 4));
                c.Places[r] = Plate(slot, r, ranked, W, rowH - 4, anim);
            }

            var note = Ui.Label(body, "Note", "", Theme.Name, 15, new Color(0.91f, 0.84f, 0.69f, 0.85f), TextAnchor.MiddleCenter, FontStyle.Italic);
            note.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 0.5f), new Vector2(0, -listTop - 2.5f * rowH), new Vector2(-24, 44));
            Shade(note, 0.9f, 2);
            c.Note = note;
        }

        /// <summary>A champion: medallion (halo, laurel and crown for the first), plaque, stepped plinth.</summary>
        HallPlace Champion(RectTransform col, int place, float podH, HallAnim anim)
        {
            var metal = Metals[place];
            bool first = place == 0;
            float step = first ? 36 : place == 1 ? 24 : 16, medal = first ? Mathf.Min(84, podH * 0.38f) : Mathf.Min(66, podH * 0.3f);
            var root = Ui.Rect("Champion" + (place + 1), col);
            root.Fill();
            var group = root.gameObject.AddComponent<CanvasGroup>();
            group.blocksRaycasts = false;
            var p = new HallPlace { Champ = true, Root = root, Group = group };

            // the plinth step: metal face with a bright lip and the numeral
            var stepImg = Ui.Image(root, "Step", Color.white, Theme.Gradient(true, 0, Color.Lerp(metal[2], Color.black, 0.15f), Color.Lerp(metal[3], Color.black, 0.35f), Color.Lerp(metal[3], Color.black, 0.65f)));
            stepImg.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(-2, step));
            var lip = Ui.Image(stepImg.transform, "Lip", metal[1]);
            lip.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 2));
            var numeral = Ui.Label(stepImg.transform, "Numeral", place == 0 ? "I" : place == 1 ? "II" : "III", Theme.Display, step >= 24 ? 15 : 12, metal[0], TextAnchor.MiddleCenter);
            numeral.rectTransform.Fill(0, 2, 0, 0);
            Shade(numeral, 0.9f, 2);

            // the plaque: name, flag + civilization, score
            float py = step + 4;
            var name = Ui.Label(root, "Name", "", Theme.Name, first ? 17 : 15, WIvory, TextAnchor.MiddleCenter);
            Fit(name, 11);
            name.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, py + 38), new Vector2(-6, 20));
            Shade(name, 0.9f, 2);
            p.Name = name;
            var meta = Ui.Label(root, "Civ", "", Theme.Name, 12, new Color(0.9f, 0.84f, 0.72f, 0.85f), TextAnchor.MiddleCenter);
            meta.horizontalOverflow = HorizontalWrapMode.Overflow;
            meta.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(8, py + 22), new Vector2(-6, 16));
            Shade(meta, 0.85f, 2);
            p.Meta = meta;
            var flag = Ui.Picture(root, "Flag", null);
            flag.rectTransform.Place(new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0.5f, 0.5f), new Vector2(0, py + 30), new Vector2(14, 14));
            flag.enabled = false;
            p.Flag = flag;
            var score = Ui.Label(root, "Score", "", Theme.Display, first ? 21 : 18, metal[0], TextAnchor.MiddleCenter);
            score.horizontalOverflow = HorizontalWrapMode.Overflow;
            score.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, py), new Vector2(0, 22));
            Shade(score, 0.9f, 3);
            p.Score = score;

            // the medallion
            float my = py + 72 + medal / 2;
            var m = Ui.Rect("Medal", root);
            m.Place(new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0.5f, 0.5f), new Vector2(0, my), new Vector2(medal, medal));
            var halo = Ui.Image(m, "Halo", new Color(metal[1].r, metal[1].g, metal[1].b, first ? 0.5f : 0.32f), Soft);
            halo.rectTransform.At(0, 0, medal * 1.9f, medal * 1.9f);
            anim.Pulse(halo, first ? 0.36f : 0.22f, first ? 0.55f : 0.34f, 4.2f + place);
            if (first)
            {
                var rays = Ui.Image(m, "Rays", new Color(1, 0.86f, 0.55f, 0.55f), Star);
                rays.rectTransform.At(0, 0, medal * 2.2f, medal * 2.2f);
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
            var coin = Ui.Image(m, "Coin", Color.white, MetalRing(place, true));
            coin.rectTransform.Place(new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0.5f, 0.5f), new Vector2(0, 2), new Vector2(22, 22));
            var cn = Ui.Label(coin.transform, "Place", (place + 1).ToString(), Theme.Display, 13, Color.Lerp(metal[3], Color.black, 0.3f), TextAnchor.MiddleCenter);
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

        /// <summary>A place from 4 on: a dark plate with the civilization's two-colour edge.</summary>
        HallPlace Plate(RectTransform slot, int r, bool ranked, float W, float h, HallAnim anim)
        {
            var group = slot.gameObject.AddComponent<CanvasGroup>();
            group.blocksRaycasts = false;
            var p = new HallPlace { Root = slot, Group = group };
            var plate = Ui.Image(slot, "Plate", Color.white, Theme.Gradient(true, 3, new Color(0.17f, 0.2f, 0.26f, 0.82f), new Color(0.09f, 0.11f, 0.15f, 0.86f)));
            plate.rectTransform.Fill();
            var po = plate.gameObject.AddComponent<Outline>();
            po.effectColor = new Color(0.79f, 0.6f, 0.31f, 0.28f); po.effectDistance = new Vector2(1, -1);
            var sheen = Ui.Image(plate.transform, "Top", new Color(1, 0.92f, 0.76f, 0.1f));
            sheen.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(-4, 1));
            var lit = Ui.Image(slot, "Lit", Color.white, Theme.Gradient(false, 3, new Color(1, 0.82f, 0.48f, 0.24f), new Color(0.9f, 0.66f, 0.3f, 0.07f)));
            lit.rectTransform.Fill();
            var lo = lit.gameObject.AddComponent<Outline>();
            lo.effectColor = new Color(1, 0.8f, 0.45f, 0.85f); lo.effectDistance = new Vector2(1, -1);
            lit.enabled = false;
            p.Lit = lit;
            anim.Pulse(lit, 0.75f, 1f, 2.6f);
            p.Edge1 = Ui.Image(slot, "Edge", Color.white);
            p.Edge1.rectTransform.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), Vector2.zero, new Vector2(3, 0));
            p.Edge2 = Ui.Image(slot, "Edge2", Color.white);
            p.Edge2.rectTransform.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), new Vector2(3, 0), new Vector2(2, 0));

            var rank = Ui.Label(slot, "Rank", (r + 1).ToString(), Theme.Display, 15, new Color(0.95f, 0.81f, 0.53f, 0.95f), TextAnchor.MiddleCenter);
            rank.rectTransform.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), new Vector2(7, 0), new Vector2(24, 0));
            Shade(rank, 0.85f, 2);
            float av = Mathf.Min(h - 6, 26);
            var ring = Ui.Image(slot, "Avatar", Color.white, Theme.Circle);
            ring.rectTransform.Place(new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(0, 0.5f), new Vector2(34, 0), new Vector2(av, av));
            p.Ring = ring;
            FaceInto(p, ring.rectTransform, av, 1.5f);

            const float ScoreW = 70;
            float metaW = Mathf.Clamp(W * 0.27f, 76, 118), nameX = 34 + av + 8;
            var name = Ui.Label(slot, "Name", "", Theme.Name, 15, WIvory, TextAnchor.MiddleLeft);
            Fit(name, 11);
            name.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 1), new Vector2(0, 0.5f), new Vector2(nameX, 0), new Vector2(-nameX - metaW - ScoreW - 6, 0));
            Shade(name, 0.85f, 2);
            p.Name = name;
            var flag = Ui.Picture(slot, "Flag", null);
            flag.rectTransform.Place(new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(0, 0.5f), new Vector2(-ScoreW - metaW, 0), new Vector2(15, 15));
            flag.enabled = false;
            p.Flag = flag;
            var meta = Ui.Label(slot, "Meta", "", Theme.Name, 12, new Color(0.84f, 0.79f, 0.7f, 0.85f), TextAnchor.MiddleLeft);
            Fit(meta, 9);
            meta.rectTransform.Place(new Vector2(1, 0), new Vector2(1, 1), new Vector2(0, 0.5f), new Vector2(-ScoreW - metaW + 20, 0), new Vector2(metaW - 22, 0));
            Shade(meta, 0.85f, 2);
            p.Meta = meta;
            var score = Ui.Label(slot, "Score", "", Theme.Display, 15, Theme.Hex("#f1dcaa"), TextAnchor.MiddleRight);
            score.horizontalOverflow = HorizontalWrapMode.Overflow;
            score.rectTransform.Place(new Vector2(1, 0), new Vector2(1, 1), new Vector2(1, 0.5f), new Vector2(-9, 0), new Vector2(ScoreW, 0));
            Shade(score, 0.85f, 2);
            p.Score = score;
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
            for (int k = 0; k < 2; k++)
            {
                var c = cells[k];
                if (c == null) continue;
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
                    p.Score.text = row == null ? "" : p.Champ ? $"{num} <size=11><color=#d9c49a>{unit}</color></size>" : num;
                    p.Flag.sprite = civ == null ? null : Theme.Emblem(civ.Id);
                    p.Flag.enabled = civ != null;
                    string civName = civ == null ? "" : Lang.T(civ.Name);
                    if (p.Champ)
                    {
                        p.Meta.text = civName;
                        p.Flag.rectTransform.anchoredPosition = new Vector2(8 - p.Meta.preferredWidth / 2 - 10, p.Flag.rectTransform.anchoredPosition.y);
                    }
                    else p.Meta.text = row == null ? "" : k == 0 && row.Games >= 0 ? (row.Games == 1 ? Lang.T("1 game") : Lang.F("{0} games", row.Games)) : civName;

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
                        p.Ring.color = row == null ? new Color(0.5f, 0.42f, 0.3f, 0.5f) : Color.Lerp(ink.C2, Theme.Hex("#e0b25e"), 0.35f);
                        p.Edge1.color = row == null ? new Color(0.5f, 0.42f, 0.3f, 0.35f) : ink.C1;
                        p.Edge2.color = row == null ? new Color(0, 0, 0, 0) : ink.C2;
                        p.Lit.enabled = row != null && row.You;
                    }
                    else
                    {
                        p.Tag.enabled = row != null && row.You;
                        p.Tag.GetComponentInChildren<Text>().enabled = p.Tag.enabled;
                    }
                    c.Anim.Target(p.Group, row == null ? (p.Champ ? 0.42f : 0.3f) : state == "loading" ? 0.5f : 1f);
                }
                c.Note.text = rows.Count > 0 ? "" : Lang.T(state == "loading" ? "Loading the leaderboard…" : state == "offline" ? "The leaderboard cannot be reached right now." : "No players on this board yet.");
                if (rows.Count > 0) c.Anim.Reveal(System.Array.ConvertAll(c.Places, x => (x.Root, x.Group)));
            }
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
}
