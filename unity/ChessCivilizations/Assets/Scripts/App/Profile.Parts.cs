// The profile's four tabs, drawn with the same parts on a phone and on a desktop (the web's ProfileView.ts):
//   the road of ranks (frames and titles, step by step), the statistics, the collection and the achievements.
// Every part takes its place and its width; only the sizes of the type differ between the two forms.
using System.Collections.Generic;
using System.Linq;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class ProfileScreen
    {
        /// <summary>A frame not won yet, tried on the player's own card (it changes nothing).</summary>
        string tryFrame;
        /// <summary>The collection's stage shows the main menu (the theme) instead of the match.</summary>
        bool menuStage;
        /// <summary>A look or a theme that is not open yet, only shown on the stage.</summary>
        Look previewLook;
        string previewTheme;
        string family = Achievements.FamilyOrder[0];

        int NameSize => Compact ? 19 : 17;
        int SmallSize => Compact ? L.Min : 16;
        int CapSize => Compact ? L.Min : 16;
        Color Primary => Theme.Hex(Catalog.Get(draft.Civ).Primary);

        /// <summary>What a step of the road of ranks asks for.</summary>
        static string NeedOf(int tier) => Balance.RankTiers[tier].mmr > 0 ? Lang.F("{0} MMR", Balance.RankTiers[tier].mmr) : Lang.F("Level {0}", Balance.RankTiers[tier].level);

        /// <summary>A sentence and its note: side by side, or one under the other on a phone.</summary>
        float Say(Transform t, string text, string note, float x, float y, float w)
        {
            var s = Ui.Label(t, "Say", text, Theme.BodyBold, Compact ? 24 : 22, Win.Ivory, TextAnchor.MiddleLeft);
            s.rectTransform.At(x, y, Compact ? w : w * 0.66f, 34, 0, 1);
            var n = Ui.Label(t, "SayNote", note, Theme.Name, SmallSize, Win.Sand, Compact ? TextAnchor.MiddleLeft : TextAnchor.MiddleRight);
            n.rectTransform.At(Compact ? x : x + w * 0.66f, Compact ? y - 34 : y, Compact ? w : w * 0.34f, 28, 0, 1);
            return y - (Compact ? 70 : 42);
        }

        // ───────── the road of ranks ─────────

        /// <summary>Six steps, each opening one frame and one title. The first two ask for a level, the others for the highest MMR
        /// reached. Frames and titles are two headings with what is worn; a press opens the six cards of one and closes the other
        /// (web: profileHTML in src/ui/ProfileView.ts). A frame that is not open yet can be tried on the player's own picture.</summary>
        float Road(Transform t, float x, float y, float w)
        {
            int level = draft.Level, peak = draft.progress.Peak, top = Balance.TopTier(level, peak);
            bool last = top + 1 >= Balance.RankTiers.Length;
            var next = last ? (level: 0, mmr: 0) : Balance.RankTiers[top + 1];
            string say = last ? Lang.T("Every rank is yours.")
                : next.mmr > 0 ? Lang.F("{0} MMR to {1}", next.mmr - Mathf.Max(peak, Balance.RatingStart), Lang.T(Catalog.Titles[top + 1].Name))
                : Lang.F("{0} levels to {1}", next.level - level, Lang.T(Catalog.Titles[top + 1].Name));
            y = Say(t, say, peak > 0 ? Lang.F("Highest MMR {0}", peak) : Lang.T("Play ranked games to climb"), x, y, w);

            if (!Compact)
            {
                float from = top > 0 && Balance.RankTiers[top].mmr > 0 ? Balance.RankTiers[top].mmr : Balance.RatingStart;
                float part = last ? 0 : next.mmr > 0 ? Mathf.Clamp01((peak - from) / (next.mmr - from)) : (level - 1f) / (next.level - 1f);
                var well = Win.Well(t, "RoadWell");
                well.rectTransform.At(x, y, w, 84, 0, 1);
                RoadLine(t, x + 12, y - 15, w - 24, (w - 24 - 5 * 12) / 6, (top + part) / (Balance.RankTiers.Length - 1), level, peak);
                y -= 84 + 14;
            }

            // the two headings: beside each other over the cards of the open one, on a phone one above the other with the cards between
            const float headH = 92, pad = 12;
            float side = Compact ? 10 : 14, hw = Compact ? w : (w - side) / 2;
            int cols = Compact ? 3 : 6;
            float gap = Compact ? 10 : 12, cw = (w - 2 * pad - (cols - 1) * gap) / cols;
            float fh = Compact ? 262 : 276, th = Compact ? 196 : 216, end = y;
            for (int k = 0; k < 2; k++)
            {
                bool frames = k == 0, shown = openRoad == k;
                float h = frames ? fh : th, cardsH = pad + 6 / cols * (h + gap) - gap + pad;
                float hx = x + (Compact ? 0 : k * (hw + side)), hy = Compact ? end : y;
                var box = RowBox(t, frames ? "RowFrame" : "RowTitle", hx, hy, hw, headH + (Compact && shown ? cardsH : 0), shown);
                int part = k;
                var head = RowHead(box, hw, headH, shown, 92, () => { openRoad = shown ? -1 : part; tryFrame = null; Paint(); }, out var thumb);
                if (frames)
                {
                    float d = draft.Frame.Art == null ? 60 : 42;
                    PlayerFrame.Round(thumb, "Ring", Theme.Avatar(draft.Civ, draft.avatar), d, draft.Frame, Primary).At(0, 0, d, d, 0.5f, 0.5f);
                }
                else Ui.Picture(thumb, "Insignia", Theme.Art("Ranks/" + draft.titleId)).rectTransform.Fill(5, 5, 5, 5);
                float tx = 9 + 92 + 16, tw = hw - tx - 46;
                Ui.Label(head, "Title", Ui.Spaced(Lang.Upper(Lang.T(frames ? "Profile frame" : "Title")), 1), Theme.Display, CapSize, Win.GoldHi, TextAnchor.MiddleLeft).rectTransform.At(tx, 15, tw, 30, 0, 0.5f);
                Ui.Label(head, "Chosen", Lang.T(frames ? draft.Frame.Name : draft.Title.Name), Theme.Name, NameSize, Win.Ivory, TextAnchor.MiddleLeft).rectTransform.At(tx, -15, tw, 30, 0, 0.5f);
                end = Compact ? hy - box.rect.height - side : Mathf.Min(end, y - headH - side);
                if (!shown) continue;
                var into = Compact ? box : RowBox(t, "RowCards", x, y - headH - side, w, cardsH, true);
                float y0 = -(Compact ? headH : 0) - pad;
                if (frames) FrameCards(into, pad, y0, cols, cw, fh, gap, level, peak);
                else TitleCards(into, pad, y0, cols, cw, th, gap, level, peak);
                if (!Compact) end = y - headH - side - cardsH;
            }
            return end;
        }

        /// <summary>Which heading of the road of ranks is open: 0 the frames, 1 the titles, -1 neither.</summary>
        int openRoad = -1;

        void FrameCards(Transform t, float x, float y, int cols, float cw, float h, float gap, int level, int peak)
        {
            for (int i = 0; i < Catalog.Frames.Length; i++)
            {
                var fd = Catalog.Frames[i];
                bool open = Balance.TierOpen(i, level, peak), trying = !open && tryFrame == fd.Id;
                var card = RoadCard(t, "Frame" + fd.Id, Lang.T(fd.Name), i, open, draft.frameId == fd.Id, trying, x + (i % cols) * (cw + gap), y - (i / cols) * (h + gap), cw, h, () =>
                {
                    if (open) { draft.frameId = fd.Id; tryFrame = null; }
                    else tryFrame = trying ? null : fd.Id;
                    Paint();
                });
                float art = fd.Art == null ? Mathf.Min(124, cw * 0.62f) : fd.Id == "crown" ? Mathf.Min(102, cw * 0.53f) : Mathf.Min(112, cw * 0.58f);
                float mid = Compact ? -92 : -98;
                var ring = PlayerFrame.Round(card, "Ring", Theme.Avatar(draft.Civ, draft.avatar), art, fd, Primary);
                ring.At(0, mid + art / 2 - (fd.Id == "crown" ? 4 : 0), art, art, 0.5f, 1);
                if (!open && fd.Art == null) ring.gameObject.AddComponent<CanvasGroup>().alpha = 0.55f;
            }
        }

        void TitleCards(Transform t, float x, float y, int cols, float cw, float h, float gap, int level, int peak)
        {
            for (int i = 0; i < Catalog.Titles.Length; i++)
            {
                var ti = Catalog.Titles[i];
                bool open = Balance.TierOpen(i, level, peak);
                int step = i;
                var card = RoadCard(t, "Rank" + ti.Id, Lang.T(ti.Name), i, open, draft.titleId == ti.Id, false, x + (i % cols) * (cw + gap), y - (i / cols) * (h + gap), cw, h, () =>
                {
                    if (!open) { app.Toast(NeedOf(step)); return; }
                    draft.ChooseTitle(ti.Id); Paint();
                });
                var pic = Ui.Picture(card, "Insignia", Theme.Art("Ranks/" + ti.Id));
                float ph = Compact ? 104 : 124;
                pic.rectTransform.At(0, -14, cw - 24, ph, 0.5f, 1);
                if (!open) pic.color = Theme.Hex("#8f8578", 0.9f);
            }
        }

        /// <summary>The dark box of a heading that opens (the collection and the road of ranks).</summary>
        static RectTransform RowBox(Transform t, string name, float x, float y, float w, float h, bool open)
        {
            var box = Ui.Image(t, name, Theme.Hex("#0c0806", open ? 0.6f : 0.42f));
            box.rectTransform.At(x, y, w, h, 0, 1);
            var edge = box.gameObject.AddComponent<Outline>();
            edge.effectColor = Theme.Hex(open ? "#8a6a3c" : "#4d3b2a"); edge.effectDistance = new Vector2(1, -1);
            return box.rectTransform;
        }

        /// <summary>The heading itself: a press over its whole width, the place of a picture at its left and an arrow at its right. The words are the caller's.</summary>
        static RectTransform RowHead(RectTransform box, float w, float headH, bool open, float thumbW, UnityEngine.Events.UnityAction toggle, out RectTransform thumb)
        {
            var head = Ui.Image(box, "Head", new Color(0, 0, 0, 0), null, true);
            head.rectTransform.At(0, 0, w, headH, 0, 1);
            var press = head.gameObject.AddComponent<Button>();
            press.targetGraphic = head;
            press.onClick.AddListener(() => { Sfx.Play(SoundName.Select); toggle(); });
            var pic = Ui.Image(head.transform, "Thumb", Color.white, Theme.Gradient(true, 0, Theme.Hex("#33271d"), Theme.Hex("#15100c")));
            thumb = pic.rectTransform;
            thumb.At(9, 0, thumbW, headH - 18, 0, 0.5f);
            // turned about its middle: the arrow points down while closed, up while open
            const float arrow = 18;
            var turn = Ui.Picture(head.transform, "Arrow", Theme.Icon("next"));
            turn.color = Theme.Hex("#d3ad66");
            turn.rectTransform.Place(new Vector2(1, 0.5f), new Vector2(1, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-14 - arrow / 2, 0), new Vector2(arrow, arrow));
            turn.rectTransform.localRotation = Quaternion.Euler(0, 0, open ? 90 : -90);
            return head.rectTransform;
        }

        /// <summary>A step's card: the picture is added by the caller; its name and what it asks for stand at the foot.</summary>
        RectTransform RoadCard(Transform t, string id, string name, int tier, bool open, bool selected, bool tried, float x, float y, float w, float h, UnityEngine.Events.UnityAction pick)
        {
            var b = Win.Card(t, id, x, y, w, h, selected, pick, tier > 3, tried);
            var r = b.GetComponent<RectTransform>();
            const float foot = 40;
            Win.Words(r, "Name", name, NameSize, open || tried ? Win.Ivory : Theme.Hex("#a99b84"), 6, -(h - foot - 50), w - 12, 50);
            Win.Need(r, NeedOf(tier), !open, w / 2, -(h - 38), w - 16, SmallSize, Theme.Hex("#d3ad66"));
            if (selected) Win.Check(r, -8, -8, Compact ? 32 : 28);
            return r;
        }

        /// <summary>The road over the two headings (desktop): six diamonds, gold up to where the player stands.</summary>
        void RoadLine(Transform t, float x, float y, float w, float cw, float at, int level, int peak)
        {
            float x0 = x + cw / 2, len = w - cw;
            Win.Bar(t, "Road", x0, y - 9, len, 7, at);
            for (int i = 0; i < Balance.RankTiers.Length; i++)
            {
                bool open = Balance.TierOpen(i, level, peak);
                float cx = x0 + len * i / (Balance.RankTiers.Length - 1);
                Gem(t, "Step" + i, cx, y - 12.5f, 18, open);
                var n = Ui.Label(t, "StepNeed" + i, NeedOf(i), Theme.BodyBold, 16, open ? Theme.Hex("#f0d08a") : Theme.Hex("#a99b84"), TextAnchor.MiddleCenter);
                n.rectTransform.At(cx - cw / 2, y - 26, cw, 26, 0, 1);
            }
        }

        /// <summary>A small diamond, gold when lit. (cx, cy) is its middle.</summary>
        static void Gem(Transform t, string name, float cx, float cy, float size, bool lit)
        {
            var e = Ui.Image(t, name, lit ? Theme.Hex("#5b3a0e") : Theme.Hex("#a27b35"));
            var rt = e.rectTransform;
            rt.anchorMin = rt.anchorMax = new Vector2(0, 1); rt.pivot = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = new Vector2(cx, cy); rt.sizeDelta = new Vector2(size, size) * 0.82f;
            rt.localRotation = Quaternion.Euler(0, 0, 45);
            var f = Ui.Image(rt, "Face", lit ? Theme.Hex("#f0cf86") : Theme.Hex("#2b211a"));
            float b = size > 12 ? 2 : 1.2f;
            f.rectTransform.Fill(b, b, b, b);
        }

        // ───────── statistics ─────────

        static Sprite dialCut;
        /// <summary>The depth of the dial: the shade in the ring's groove and the deeper middle, each with a lit lower lip.</summary>
        static Sprite DialCut
        {
            get
            {
                if (dialCut != null) return dialCut;
                const int size = 320; const float half = size / 2f, mid = half * 0.71f;
                float At(float x, float y, float drop) => new Vector2(x - half, y - half - drop).magnitude;
                float Shade(float inside, float blur) { float s = Mathf.Clamp01(0.5f - inside / blur); return s * s * (3 - 2 * s); }
                return dialCut = MenuScreen.Draw(size, size, (x, y) =>
                {
                    float r = At(x, y, 0);
                    if (r > half) return new Color(0, 0, 0, 0);
                    if (r <= mid) return Color.Lerp(Theme.Hex("#100b09"), Color.black, Shade(mid - At(x, y, 9), 22));
                    if (At(x, y, 2.5f) <= mid) return new Color(1, 0.88f, 0.67f, 0.3f);
                    return new Color(0, 0, 0, Mathf.Max(0.85f * Shade(half - At(x, y, 8), 20), half - r < 2.5f ? 0.7f : 0));
                }, 100, default, 2);
            }
        }

        /// <summary>The record: a dial with the share won, then the three results on one bar.</summary>
        void RecordPanel(Transform t, float x, float y, float w, float h)
        {
            var p = Win.Panel(t, "Record", x, y, w, h);
            float dial = h - (Compact ? 34 : 38), pad = Compact ? 18 : 22, share = draft.matches == 0 ? 0 : draft.victories / (float)draft.matches;
            var ring = Ui.Rect("Dial", p).At(pad, 0, dial, dial, 0, 0.5f);
            Ui.Image(ring, "DialEdge", new Color(0, 0, 0, 0.45f), Theme.Circle).rectTransform.Fill(-4, -4, -4, -4);
            Ui.Image(ring, "DialTrack", Theme.Hex("#1a1310"), Theme.Circle).rectTransform.Fill();
            var fill = Ui.Image(ring, "DialFill", Theme.Hex("#b27f38"), Theme.Circle);
            fill.rectTransform.Fill();
            fill.type = Image.Type.Filled; fill.fillMethod = Image.FillMethod.Radial360; fill.fillOrigin = (int)Image.Origin360.Top; fill.fillClockwise = true;
            fill.fillAmount = share;
            Ui.Image(ring, "DialCut", Color.white, DialCut).rectTransform.Fill();
            string rate = draft.matches == 0 ? "–" : (share * 100).ToString(share * 100 % 1 < 0.05f ? "0" : "0.#", Lang.Tr ? new System.Globalization.CultureInfo("tr-TR") : System.Globalization.CultureInfo.InvariantCulture) + "%";
            var v = Ui.Label(p, "Rate", rate, Theme.Display, Compact ? 36 : 38, Theme.Hex("#f8e2ae"), TextAnchor.MiddleCenter);
            v.rectTransform.At(pad + dial * 0.13f, 16, dial * 0.74f, 50, 0, 0.5f);
            Win.Words(p, "RateLabel", Lang.T("Win rate"), Compact ? 17 : 16, Win.Sand, pad + dial * 0.2f, -(h / 2 + 8), dial * 0.6f, 44, TextAnchor.UpperCenter, Theme.Name);

            float rx = pad + dial + (Compact ? 20 : 30), rw = w - rx - pad, top = -(h - 150) / 2;
            string big = Compact ? "28" : "30", mut = "#cdb48c";
            var all = Ui.Label(p, "Matches", $"<size={big}><color=#efe4cf>{draft.matches}</color></size>  <color={mut}>{Lang.T("Total matches")}</color>", Theme.BodyBold, SmallSize, Win.Sand, TextAnchor.LowerLeft);
            all.rectTransform.At(rx, top + 6, rw * 0.66f, 44, 0, 1);
            var mates = Ui.Label(p, "Mates", $"<size={big}><color=#efe4cf>{draft.checkmates}</color></size>  <color={mut}>{Lang.T("Checkmates")}</color>", Theme.BodyBold, SmallSize, Win.Sand, TextAnchor.LowerRight);
            mates.rectTransform.At(rx + rw * 0.5f, top + 6, rw * 0.5f, 44, 0, 1);

            var results = new (string key, int n, Color c, Color a, Color b)[]
            {
                ("Victories", draft.victories, Win.Bright, Theme.Hex("#8d6325"), Theme.Hex("#d9ad5e")),
                ("Draws", draft.draws, Theme.Hex("#d8d3ca"), Theme.Hex("#6b665f"), Theme.Hex("#a8a29a")),
                ("Defeats", draft.defeats, Theme.Hex("#e58c8c"), Theme.Hex("#5b141c"), Theme.Hex("#94343c")),
            };
            Win.Bar(p, "Split", rx, top - 48, rw, 16, 0);
            var split = p.Find("Split"); float sx = 0, sw = rw, sum = Mathf.Max(1, draft.victories + draft.draws + draft.defeats);
            for (int i = 0; i < 3; i++)
            {
                float part = sw * results[i].n / sum;
                if (part > 2) Win.Fill(split, sx, part - (sx + part < sw - 1 ? 2 : 0), 16, results[i].a, results[i].b);
                sx += part;
                float cw = rw / 3;
                var n = Ui.Label(p, "N" + results[i].key, results[i].n.ToString(), Theme.Display, Compact ? 34 : 36, results[i].c, TextAnchor.MiddleCenter);
                n.rectTransform.At(rx + i * cw, top - 72, cw, 48, 0, 1);
                var l = Ui.Label(p, "L" + results[i].key, Lang.T(results[i].key), Theme.Name, SmallSize, Win.Sand, TextAnchor.MiddleCenter);
                l.rectTransform.At(rx + i * cw + 3, top - 116, cw - 6, 28, 0, 1);
                if (i > 0) { var line = Ui.Image(p, "Div" + i, Theme.Hex("#c99a4e", 0.25f)); line.rectTransform.At(rx + i * cw, top - 78, 1, 64, 0, 1); }
            }
        }

        /// <summary>A line of words with a number at its right end, over a bar.</summary>
        void Goal(Transform p, string what, string value, float share, float x, float y, float w)
        {
            var b = Ui.Label(p, "GoalValue", value, Theme.BodyBold, SmallSize, Theme.Hex("#f0d08a"), TextAnchor.MiddleRight);
            float bw = b.preferredWidth + 4;
            b.rectTransform.At(x + w - bw, y, bw, 28, 0, 1);
            var a = Ui.Label(p, "Goal", what, Theme.Name, SmallSize, Win.Sand, TextAnchor.MiddleLeft);
            a.rectTransform.At(x, y, w - bw - 12, 28, 0, 1);
            Win.Bar(p, "GoalBar", x, y - 33, w, 10, share);
        }

        void RatingPanel(Transform t, float x, float y, float w, float h)
        {
            var p = Win.Panel(t, "Rating", x, y, w, h);
            float pad = Compact ? 22 : 24, iw = w - 2 * pad;
            Win.PanelTitle(p, Lang.T("MMR (ranked)"), pad, -14, iw, CapSize);
            var pr = draft.progress;
            var n = Ui.Label(p, "Mmr", pr.hasRating ? pr.rating.mmr.ToString() : "—", Theme.Display, Compact ? 50 : 52, Win.Bright, TextAnchor.MiddleLeft);
            float nw = n.preferredWidth + 6;
            n.rectTransform.At(pad, -46, nw, 60, 0, 1);
            var s = Ui.Label(p, "Peak", pr.hasRating ? Lang.F("Peak {0} · {1} ranked games", pr.rating.peak, pr.rating.games) : Lang.T("No ranked game yet"), Theme.Name, SmallSize, Win.Sand, TextAnchor.MiddleLeft);
            s.rectTransform.At(pad + nw + 14, -58, iw - nw - 14, 40, 0, 1);
            // the next thing the rating opens: a civilization look, or a step of the road of ranks
            int peak = pr.Peak, step = System.Array.FindIndex(Balance.RankTiers, r => r.mmr > peak);
            var look = ProgressEngine.NextUnlock(pr);
            string what = null; int need = 0;
            if (look != null && (step < 0 || Balance.CosmeticMmr(look.Value) < Balance.RankTiers[step].mmr))
            {
                need = Balance.CosmeticMmr(look.Value);
                what = Lang.T(look.Value == CosmeticCategory.Board ? "Civilization boards" : look.Value == CosmeticCategory.Hall ? "Civilization halls" : "Civilization piece sets");
            }
            else if (step >= 0) { need = Balance.RankTiers[step].mmr; what = Lang.F("{0} and {1}", Lang.T(Catalog.Titles[step].Name), Lang.T(Catalog.Frames[step].Name)); }
            if (what != null) Goal(p, what, Lang.F("{0} MMR", need), peak / (float)need, pad, -(h - 64), iw);
            else { var d = Ui.Label(p, "Goal", Lang.T("Every rank is yours."), Theme.Name, SmallSize, Win.Sand, TextAnchor.MiddleLeft); d.rectTransform.At(pad, -(h - 50), iw, 28, 0, 1); }
        }

        void PointsPanel(Transform t, float x, float y, float w, float h)
        {
            var p = Win.Panel(t, "GamePoints", x, y, w, h);
            float pad = Compact ? 22 : 24, iw = w - 2 * pad;
            var pr = draft.progress;
            Win.PanelTitle(p, Lang.T("Game points"), pad, -14, iw, CapSize, draft.Points.ToString());
            var modes = new (string, int)[] { ("Lessons", pr.tutorial), ("Vs computer", pr.single), ("Vs players", pr.vs) };
            for (int i = 0; i < 3; i++)
            {
                float ly = -52 - i * (Compact ? 36 : 33);
                var l = Ui.Label(p, "Mode" + i, Lang.T(modes[i].Item1), Theme.Name, SmallSize, Win.Ivory, TextAnchor.MiddleLeft);
                l.rectTransform.At(pad, ly, 190, 28, 0, 1);
                Win.Bar(p, "ModeBar" + i, pad + 200, ly - 10, iw - 200 - 80, 10, draft.Points > 0 ? modes[i].Item2 / (float)draft.Points : 0);
                var v = Ui.Label(p, "ModePts" + i, modes[i].Item2.ToString(), Theme.BodyBold, SmallSize, Theme.Hex("#f0d08a"), TextAnchor.MiddleRight);
                v.rectTransform.At(pad + iw - 72, ly, 72, 28, 0, 1);
            }
        }

        void AwardPanel(Transform t, float x, float y, float w, float h)
        {
            var p = Win.Panel(t, "AchievementPoints", x, y, w, h);
            float pad = Compact ? 22 : 24, iw = w - 2 * pad;
            var pr = draft.progress;
            Win.PanelTitle(p, Lang.T("Achievement points"), pad, -14, iw, CapSize, pr.achievementPoints.ToString());
            var last = pr.awards.LastOrDefault();
            var ach = last == null ? null : Achievements.All.FirstOrDefault(a => a.Id == last.achievementId);
            int done = Achievements.All.Count(a => ProgressEngine.State(pr, a).Complete);
            Goal(p, ach != null ? Lang.F("Last: {0} (+{1})", ach.Name, last.points) : Lang.T("No achievement yet"), $"{done} / {Achievements.All.Length}", done / (float)Achievements.All.Length, pad, -48, iw);
            var link = Ui.Label(p, "All", Lang.T("All achievements") + "  ›", Theme.BodyBold, SmallSize, Win.GoldHi, TextAnchor.MiddleLeft);
            link.raycastTarget = true;
            link.rectTransform.At(pad, -(h - 48), iw, 42, 0, 1);
            var b = link.gameObject.AddComponent<Button>();
            b.targetGraphic = link;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); Go(Mode.Achievements); });
        }

        static string ModeName(MatchRecord r) => Lang.T(r.mode == "vsLocal" ? "Local Match" : r.mode == "ranked" ? "Ranked" : r.mode == "friend" ? "Play a Friend" : "Vs computer")
            + (r.mode == "single" ? " · " + Lang.T(((Difficulty)r.difficulty).ToString()) : "");
        static string OpponentOf(MatchRecord r) => r.mode == "vsLocal" ? Lang.T("Guest") : (string.IsNullOrEmpty(r.opponentName) ? "" : r.opponentName + " · ") + Lang.T(Catalog.Get((Civ)r.opponentCiv).Name);
        static string PointsOf(MatchRecord r) => r.points > 0 ? "+" + r.points : r.xp > 0 ? $"+{r.xp} XP" : "";
        static string DayOf(MatchRecord r) => System.DateTime.TryParseExact(r.date ?? "", "yyyy-MM-dd HH:mm", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var d)
            ? d.ToString("dd MMM HH:mm", Lang.Tr ? new System.Globalization.CultureInfo("tr-TR") : System.Globalization.CultureInfo.InvariantCulture) : r.date;
        static (string, Color) ResultOf(MatchRecord r) => r.outcome == "victory" ? (Lang.T("Victory"), Win.Bright) : r.outcome == "defeat" ? (Lang.T("Defeat"), Theme.Hex("#e58c8c")) : (Lang.T("Draw"), Theme.Hex("#d8d3ca"));

        /// <summary>The first battle's invitation, where there is no history yet; returns the height it takes.</summary>
        float NoHistory(Transform p, float x, float y, float w)
        {
            float y1 = Win.Para(p, "NoGames", Lang.T("No matches yet – your first battle awaits."), x, y, w, SmallSize, Win.Text);
            var go = Win.Plate(p, "FirstBattle", Lang.T("Begin your first battle"), true, () => { app.Mode = MatchMode.Single; app.Show(ScreenId.MatchSetup); }, 17);
            float bw = Mathf.Min(w, 420);
            go.GetComponent<RectTransform>().At(x + (w - bw) / 2, y1 - 4, bw, 68, 0, 1);
            return y - y1 + 76;
        }

        // ───────── the collection ─────────

        struct TileInfo { public string Id, Name, Need; public Sprite Art; public bool Piece, Selected, Open, Shown; public System.Action Pick; }

        List<TileInfo> LookTiles(CosmeticCategory cat)
        {
            string selected = Of(draft.look, cat), shown = previewLook == null ? null : Of(previewLook, cat);
            return Looks.Visible(cat, draft.Civ).Select(it =>
            {
                bool open = Looks.IsOpen(it, draft.progress);
                return new TileInfo
                {
                    Id = cat + it.Id, Name = Lang.T(LookName(cat, it.Id)), Piece = cat == CosmeticCategory.Pieces,
                    Art = cat == CosmeticCategory.Board ? Theme.LookBoardThumb(it.Id) : cat == CosmeticCategory.Hall ? (it.Id == Looks.Classic ? ClassicHall : Theme.HallView(it.Id)) : Theme.Piece(it.Id, Side.White, PieceType.King),
                    Selected = it.Id == selected, Open = open, Shown = shown == it.Id && it.Id != selected,
                    Need = it.Level > 0 ? Lang.F("Level {0}", it.Level) : Lang.F("{0} MMR", Balance.CosmeticMmr(cat)),
                    Pick = () =>
                    {
                        menuStage = false; previewTheme = null;
                        if (open) { Put(draft.look, cat, it.Id); previewLook = null; }
                        else { previewLook = (previewLook ?? draft.look).Copy(); Put(previewLook, cat, it.Id); }
                        Paint();
                    },
                };
            }).ToList();
        }

        List<TileInfo> ThemeTiles()
        {
            string selected = Looks.EffectiveTheme(draft.menuThemeId, draft.progress);
            return Looks.Themes.Select(th =>
            {
                bool open = Looks.IsThemeOpen(th, draft.progress);
                return new TileInfo
                {
                    Id = "Theme" + th.Id, Name = th.Name, Art = Theme.HallView(th.Art), Selected = th.Id == selected, Open = open, Shown = previewTheme == th.Id && th.Id != selected,
                    Need = Lang.F("Level {0}", th.Level),
                    Pick = () => { menuStage = true; previewLook = null; if (open) { draft.menuThemeId = th.Id; previewTheme = null; } else previewTheme = th.Id; Paint(); },
                };
            }).ToList();
        }

        static string Of(Look l, CosmeticCategory c) => c == CosmeticCategory.Board ? l.board : c == CosmeticCategory.Hall ? l.hall : l.pieces;
        static void Put(Look l, CosmeticCategory c, string id) { if (c == CosmeticCategory.Board) l.board = id; else if (c == CosmeticCategory.Hall) l.hall = id; else l.pieces = id; }
        static string LookName(CosmeticCategory c, string id) => c == CosmeticCategory.Pieces ? Looks.SetName(id) : id == Looks.Classic ? (c == CosmeticCategory.Board ? "Classic board" : "Classic hall") : c == CosmeticCategory.Board ? Catalog.Board(id).Name : Catalog.Hall(id).Name;
        /// <summary>The closed choices on the stage, by name.</summary>
        string TryingNames => menuStage ? Looks.Theme(previewTheme).Name
            : string.Join(" · ", Balance.Categories.Where(c => Of(previewLook, c) != Of(draft.look, c)).Select(c => Lang.T(LookName(c, Of(previewLook, c)))));
        bool Trying => menuStage ? previewTheme != null : previewLook != null;

        /// <summary>The line of the collection whose choices are open (none: only the four headings).</summary>
        int openRow = -1;

        /// <summary>Board, hall, pieces and menu theme as four headings, each with the picture and the name of what is chosen; a press
        /// opens its choices under it and closes the others (web: rowHTML in src/ui/ProfileView.ts). Returns the y below the last one.</summary>
        float CollectionRows(Transform t, float x, float y, float w, float headH, float tileH, float gap)
        {
            const float pad = 12, condH = 28;
            for (int i = 0; i < 4; i++)
            {
                if (i == 3) { Row(3, Lang.T("Menu Theme"), Looks.Theme(Looks.EffectiveTheme(draft.menuThemeId, draft.progress)).Name, null, ThemeTiles()); break; }
                var cat = Balance.Categories[i];
                int need = Balance.CosmeticMmr(cat);
                Row(i, Lang.T(cat == CosmeticCategory.Board ? "Board" : cat == CosmeticCategory.Hall ? "Hall" : "Pieces"), Lang.T(LookName(cat, Of(draft.look, cat))),
                    draft.progress.Peak >= need ? null : Lang.F("Civilization items open at {0} MMR", need), LookTiles(cat));
            }
            return y + gap;

            void Row(int index, string title, string chosen, string cond, List<TileInfo> tiles)
            {
                bool open = openRow == index;
                float openH = open ? (cond != null ? condH : 0) + tileH + pad + 4 : 0;
                var box = RowBox(t, "Row" + index, x, y, w, headH + openH, open);
                float tw = (headH - 18) * 1.45f;
                var head = RowHead(box, w, headH, open, tw, () =>
                {
                    openRow = open ? -1 : index;
                    // the stage shows what the open line changes
                    if (!open && menuStage != (index == 3)) { menuStage = index == 3; previewLook = null; previewTheme = null; }
                    Paint();
                }, out var thumb);
                thumb.gameObject.AddComponent<RectMask2D>();
                var own = tiles.Find(o => o.Selected);
                if (own.Art != null)
                {
                    if (own.Piece) Ui.Picture(thumb, "Piece", own.Art).rectTransform.Fill(3, 3, 3, 3);
                    else Ui.Cover(thumb, "Img", own.Art, Color.white);
                }
                const float arrow = 18;
                float tx = 9 + tw + 16, titleW = Compact ? 206 : 190, cx = tx + titleW + 10;
                Ui.Label(head, "Title", Ui.Spaced(Lang.Upper(title), 1), Theme.Display, CapSize, Win.GoldHi, TextAnchor.MiddleLeft).rectTransform.At(tx, 0, titleW, headH, 0, 0.5f);
                Ui.Label(head, "Chosen", chosen, Theme.Name, NameSize, Win.Ivory, TextAnchor.MiddleLeft).rectTransform.At(cx, 0, w - cx - arrow - 28, headH, 0, 0.5f);
                if (open)
                {
                    float ty = -headH;
                    if (cond != null)
                    {
                        Ui.Label(box.transform, "Cond", cond, Theme.Name, SmallSize, Theme.Hex("#d3ad66"), TextAnchor.MiddleLeft).rectTransform.At(pad, ty, w - 2 * pad, condH - 4, 0, 1);
                        ty -= condH;
                    }
                    float tg = Compact ? 8 : 10, one = (w - 2 * pad - (tiles.Count - 1) * tg) / tiles.Count;
                    for (int n = 0; n < tiles.Count; n++) Tile(box.transform, tiles[n], pad + n * (one + tg), ty - 2, one, tileH);
                }
                y -= headH + openH + gap;
            }
        }

        static Sprite classicHall;
        /// <summary>The classic hall: a warm dark vignette (no painting).</summary>
        static Sprite ClassicHall => classicHall != null ? classicHall : classicHall = Theme.Gradient(true, 0, Theme.Hex("#1b1714"), Theme.Hex("#4a3a2c"), Theme.Hex("#1b1714"));

        /// <summary>A choice: its picture over its name; a closed one is dimmed (not while it is on the stage) and says along its foot what opens it (a tap shows it on the stage).</summary>
        void Tile(Transform parent, TileInfo o, float x, float y, float w, float h)
        {
            var b = Win.Card(parent, "Tile" + o.Id, x, y, w, h, o.Selected, () => o.Pick(), false, o.Shown);
            var r = b.GetComponent<RectTransform>();
            int fs = Compact ? 17 : 16;
            var name = Ui.Label(r, "Name", o.Name, Theme.BodyBold, fs, o.Open ? Win.Ivory : Theme.Hex("#a99b84"), TextAnchor.MiddleCenter);
            bool two = name.preferredWidth > w - 10;
            float nh = two ? fs * 2.15f : fs * 1.5f;
            Object.Destroy(name.gameObject); name.gameObject.SetActive(false);
            Win.Words(r, "Name", o.Name, fs, o.Open || o.Shown ? Win.Ivory : Theme.Hex("#a99b84"), 3, -(h - nh - 4), w - 6, nh);
            var clip = Ui.Rect("Clip", r).Fill(5, 5, 5, nh + 5);
            clip.gameObject.AddComponent<RectMask2D>();
            float chipH = fs * 1.6f;
            if (o.Piece)
            {
                Ui.Image(clip, "Bg", Color.white, Theme.Gradient(true, 0, Theme.Hex("#33271d"), Theme.Hex("#15100c"))).rectTransform.Fill();
                var pc = Ui.Picture(clip, "Piece", o.Art);
                pc.rectTransform.Fill(4, 3, 4, o.Open ? 2 : chipH * 0.6f);
                if (!o.Open && !o.Shown) pc.color = Theme.Hex("#b5aca0");
            }
            else Ui.Cover(clip, "Img", o.Art, o.Open || o.Shown ? Color.white : Theme.Hex("#b0a79b"));
            if (!o.Open)
            {
                var chip = Ui.Image(clip, "Chip", Theme.Hex("#0a0705", 0.8f));
                float cw = w - 10;
                chip.rectTransform.At(0, 0, cw, chipH, 0.5f, 0);
                Win.Need(chip.transform, o.Need, !Compact, cw / 2, -fs * 0.06f, cw - 8, fs - 1, Theme.Hex("#f3d590"));
            }
            if (o.Selected) Win.Check(r, -7, -7, Compact ? 26 : 24);
        }

        const string Showcase = "r2qk2r/1pp2ppp/p1npbn2/2b1p3/2B1P3/2PP1N1P/PP1N1PP1/R1BQK2R w KQkq - 1 8";

        /// <summary>The stage: board, pieces and hall together, or the main menu's painting.</summary>
        void Stage(Transform t, float x, float y, float w, float h)
        {
            var edge = Ui.Image(t, "Stage", Trying ? Win.Lit : Win.Bronze, null, true);
            edge.rectTransform.At(x, y, w, h, 0, 1);
            float e = Trying ? 2.5f : 1.5f;
            var clip = Ui.Rect("Clip", edge.transform).Fill(e, e, e, e);
            clip.gameObject.AddComponent<RectMask2D>();
            if (menuStage)
            {
                var th = Looks.Theme(previewTheme ?? Looks.EffectiveTheme(draft.menuThemeId, draft.progress));
                Ui.Cover(clip, "Painting", Theme.HallView(th.Art), Color.white);
                var foot = Ui.Image(clip, "Foot", Color.white, Theme.Gradient(true, 0, new Color(0.03f, 0.02f, 0.01f, 0), new Color(0.03f, 0.02f, 0.01f, 0.85f)));
                foot.rectTransform.Place(Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 62));
                var n = Ui.Label(clip, "ThemeName", th.Name, Theme.BodyBold, NameSize, Win.Ivory, TextAnchor.MiddleCenter);
                n.rectTransform.Place(Vector2.zero, new Vector2(1, 0), new Vector2(0.5f, 0), new Vector2(0, 6), new Vector2(-12, 30));
                return;
            }
            var look = previewLook ?? draft.look;
            if (look.hall == Looks.Classic) Ui.Image(clip, "Hall", Color.white, ClassicHall).rectTransform.Fill();
            else Ui.Cover(clip, "Hall", Theme.HallView(look.hall), Color.white);
            float bs = Mathf.Min(w, h) - (Compact ? 14 : 34);
            var holder = Ui.Rect("BoardHolder", clip);
            holder.At(0, 0, bs, bs);
            var view = BoardView.Create(holder, bs, look.board, Looks.PieceSet(look), Side.White);
            view.SetPosition(new ChessBoard(Showcase));
            view.SetInteractive(false);
        }

        void StageSwitch(Transform t, float x, float y, float w, float h) =>
            Win.Segments(t, "View", new[] { Lang.T("Match"), Lang.T("Main menu") }, menuStage ? 1 : 0, i => { menuStage = i == 1; previewLook = null; previewTheme = null; Paint(); }, x, y, w, h, NameSize);

        /// <summary>Under or beside the stage: the player's civilization with its army and the shop; while a closed choice is only
        /// looked at, the way back to the own choice instead.</summary>
        void CivBox(Transform t, float x, float y, float w, float plateH)
        {
            if (Trying)
            {
                Win.Words(t, "Trying", Lang.T("Only a look: your choice has not changed."), SmallSize, Win.GoldHi, x, y, w, 56, TextAnchor.MiddleCenter, Theme.Name);
                Win.Plate(t, "EndPreview", Lang.T("Back to my choice"), false, () => { previewLook = null; previewTheme = null; Paint(); }, Compact ? L.Min : 15).GetComponent<RectTransform>().At(x, y - 64, w, plateH, 0, 1);
                return;
            }
            var def = Catalog.Get(draft.Civ);
            var flag = Ui.Picture(t, "CivFlag", Theme.Banner(draft.Civ));
            flag.rectTransform.At(x + 4, y, 36, 58, 0, 1);
            var n = Ui.Label(t, "CivName", Lang.T(def.Name), Theme.BodyBold, Compact ? 22 : 20, Win.Ivory, TextAnchor.MiddleLeft);
            n.rectTransform.At(x + 52, y - 1, w - 56, 32, 0, 1);
            var s = Ui.Label(t, "CivNote", Lang.T("Your civilization"), Theme.Name, SmallSize, Win.Sand, TextAnchor.MiddleLeft);
            s.rectTransform.At(x + 52, y - 29, w - 56, 28, 0, 1);
            float pw = (w - 8) / 2;
            Win.Plate(t, "Army", Lang.T("Your army"), false, () => Go(Mode.Army), Compact ? L.Min : 15).GetComponent<RectTransform>().At(x, y - 66, pw, plateH, 0, 1);
            Win.Plate(t, "Shop", Lang.T("Shop"), false, OpenShop, Compact ? L.Min : 15).GetComponent<RectTransform>().At(x + pw + 8, y - 66, pw, plateH, 0, 1);
        }

        // ───────── achievements ─────────

        static string FamilyIcon(string f) => f switch { "tutorial" => "book", "single" => "cpu", "vs" => "swords", "skill" => "star", "points" => "rank", _ => "shield" };
        static string FamilyName(string f) => Lang.T(f switch { "tutorial" => "Lessons", "single" => "Vs computer", "vs" => "Vs players", "skill" => "Skills", "points" => "Game points", _ => "Civilization collection" });

        /// <summary>The six families as tabs, each with what is won in it; returns the y below them.</summary>
        float Families(Transform t, float x, float y, float w)
        {
            int cols = Compact ? 3 : 6;
            float gap = 8, cw = (w - (cols - 1) * gap) / cols, h = Compact ? 88 : 80;
            for (int i = 0; i < Achievements.FamilyOrder.Length; i++)
            {
                string f = Achievements.FamilyOrder[i];
                bool on = f == family;
                var list = Achievements.All.Where(a => a.Family == f).ToList();
                int done = list.Count(a => ProgressEngine.State(draft.progress, a).Complete);
                var r = Win.Card(t, "Family" + f, x + (i % cols) * (cw + gap), y - (i / cols) * (h + gap), cw, h, on, () => { if (family == f) return; family = f; Paint(); }).GetComponent<RectTransform>();
                float ic = Compact ? 24 : 28;
                var pic = Ui.Picture(r, "Icon", Theme.Icon(FamilyIcon(f)));
                pic.color = on ? Win.Bright : Theme.Hex("#b08a4c");
                pic.rectTransform.At(Compact ? 12 : 16, 4, ic, ic, 0, 0.5f);
                float tx = ic + (Compact ? 22 : 30), tw = cw - tx - 6;
                string fam = FamilyName(f);
                int fs = Compact ? 17 : 17;
                Win.Words(r, "Name", fam, fs, Win.Ivory, tx, -6, tw, 42, TextAnchor.MiddleLeft).rectTransform.anchoredPosition = new Vector2(tx, -2);
                var n = Ui.Label(r, "Won", $"{done} / {list.Count}", Theme.Name, Compact ? 17 : 16, on ? Win.Bright : Win.Sand, TextAnchor.MiddleLeft);
                n.rectTransform.At(tx, 14, tw, 24, 0, 0);
                Win.Bar(r, "Share", 9, -(h - 13), cw - 18, 5, done / (float)list.Count);
            }
            return y - ((Achievements.FamilyOrder.Length + cols - 1) / cols) * (h + gap) - 6;
        }

        /// <summary>One achievement: its medal (iron, bronze once begun, gold when won), its name and what it asks for, the points,
        /// and how far it is. Returns the height it took.</summary>
        float Medal(Transform t, Achievement a, float x, float y, float w, float fixedH = 0)
        {
            var st = ProgressEngine.State(draft.progress, a);
            float ms = Compact ? 82 : 74, tx = ms + (Compact ? 28 : 24), tw = w - tx - 16;
            int ds = Compact ? 18 : 16;
            var probe = Ui.Label(t, "Probe", a.Desc, Theme.Name, ds, Color.clear);
            bool two = probe.preferredWidth > tw;
            probe.gameObject.SetActive(false); Object.Destroy(probe.gameObject);
            float h = fixedH > 0 ? fixedH : two ? 128 : 106;

            var r = Win.Slot(t, "Ach" + a.Id, x, y, w, h, st.Complete ? Win.Gold : (Color?)null);
            if (st.Complete)
            {
                var warm = Ui.Image(r, "Warm", Color.white, Theme.Gradient(false, 0, Theme.Hex("#f0c874", 0.26f), Theme.Hex("#8c6024", 0.08f), Theme.Hex("#8c6024", 0.04f)));
                warm.rectTransform.Fill(2, 2, 2, 2);
            }
            string metal = st.Complete ? "gold" : st.TiersDone > 0 || st.Value > 0 ? "bronze" : "iron";
            var medal = Ui.Picture(r, "Medal", Theme.Art("Ui/medal-" + metal));
            medal.rectTransform.At(13, 0, ms, ms, 0, 0.5f);
            var sign = Ui.Picture(medal.transform, "Sign", Theme.Icon(FamilyIcon(a.Family)));
            sign.color = metal == "gold" ? Theme.Hex("#5b3508") : metal == "bronze" ? Theme.Hex("#4a1f09") : Theme.Hex("#a39a8e");
            sign.rectTransform.At(0, 0, ms * 0.4f, ms * 0.4f);

            int points = st.Complete ? a.Tiers.Sum(q => q.Points) : st.NextPoints;
            var pts = Ui.Label(r, "Pts", "+" + points, Theme.Display, Compact ? 21 : 19, Theme.Hex("#f0d08a"), TextAnchor.MiddleRight);
            pts.rectTransform.At(-16, -9, 60, 30, 1, 1);
            var nm = Ui.Label(r, "Name", a.Name, Theme.BodyBold, Compact ? 21 : 19, Win.Ivory, TextAnchor.MiddleLeft);
            nm.rectTransform.At(tx, -9, tw - 62, 30, 0, 1);
            var d = Win.Words(r, "Desc", a.Desc, ds, Theme.Hex("#bda88a"), tx, -38, tw, 48, TextAnchor.UpperLeft, Theme.Name);
            d.rectTransform.anchoredPosition = new Vector2(tx, -38);

            float fy = 11, right = 16;
            if (a.Tiers.Length > 1)
                for (int i = a.Tiers.Length - 1; i >= 0; i--) { Gem(r, "Tier" + i, w - right - 6, -(h - fy - 13), 11, i < st.TiersDone); right += 17; }
            if (st.Complete)
            {
                var tick = Ui.Picture(r, "Tick", Theme.Icon("check"));
                tick.color = Win.Bright; tick.rectTransform.At(tx, fy + 4, 18, 18, 0, 0);
                var won = Ui.Label(r, "Won", Lang.T("Complete"), Theme.BodyBold, Compact ? 17 : 16, Win.Bright, TextAnchor.MiddleLeft);
                won.rectTransform.At(tx + 26, fy, 220, 26, 0, 0);
            }
            else
            {
                var v = Ui.Label(r, "Value", $"{Mathf.Min(st.Value, st.Target)} / {st.Target}", Theme.BodyBold, Compact ? 17 : 16, Win.Sand, TextAnchor.MiddleRight);
                float vw = v.preferredWidth + 4;
                v.rectTransform.At(w - right - (right > 16 ? 6 : 0) - vw, fy, vw, 26, 0, 0);
                Win.Bar(r, "Bar", tx, -(h - fy - 17), w - right - vw - tx - 18, 8, st.Value / (float)Mathf.Max(1, st.Target));
            }
            return h;
        }

        void Go(Mode to)
        {
            if (mode == to) return;
            mode = to; armyShown = false; avatarOpen = false; tryFrame = null; previewLook = null; previewTheme = null;
            Paint();
        }
    }
}
