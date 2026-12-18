// Match screen, upright phone form (unity/PHONE-LAYOUT.md), on the portrait canvas (Boot.PortraitW wide):
//   title (crown · mode or CHESS CIVILIZATIONS) with the opening under it, the match menu at the right;
//   the strip of the side at the top of the board (civilization banner, portrait ring, name, civilization · side,
//   rank, captured pieces; the turn tag and the clock at the right); the board across the screen;
//   the other side's strip; a stone well with the status and the latest moves (a tap opens the history sheet);
//   a row of tool plates (Undo · Redo · Hint · Flip; online: Resign · Draw · Phrases · Flip).
// The hint / lesson caption covers the top strip while it shows; the review strip covers the tools.
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public partial class GameScreen
    {
        public override bool SupportsCompact => true;

        // ColW / StripH: the board-top overlays of online play (claim bar) are placed in `column` (the board's square)
        const float PW = Boot.PortraitW, CBoard = 576, ColW = CBoard, StripH = 84, TopH = 84, WellH = 92, ToolH = 76, Gap = 10, SW = PW - 24;
        RectTransform column, movesScrim;
        float stripH, topStripY, bottomStripY;
        UnityEngine.UI.Text movesPeek;

        /// <summary>Places the board and works out the rows for the screen's height.</summary>
        void CompactFrame()
        {
            float H = Boot.Canvas.y;
            stripH = Mathf.Clamp((H - TopH - CBoard - WellH - ToolH - 6 * Gap - 12) / 2, 80, 140);
            topStripY = -(TopH + Gap);
            float boardY = topStripY - stripH - Gap;
            bottomStripY = boardY - CBoard - Gap;
            boardHolder = Ui.Rect("BoardHolder", root).At(0, boardY, CBoard, CBoard, 0.5f, 1);
            column = Ui.Rect("Column", root).At(0, boardY, CBoard, CBoard, 0.5f, 1);
        }

        void CompactPanel()
        {
            CompactTop();
            aiBanner = CompactStrip(true);
            playerBanner = CompactStrip(false);
            aiStrip = aiBanner; playerStrip = playerBanner;

            // the well: status on the left, the latest moves on the right (a tap opens the whole history)
            float wellY = 12 + ToolH + Gap;
            var well = Win.Well(root, "StatusWell");
            well.rectTransform.At(0, wellY, SW, WellH, 0.5f, 0);
            var wt = well.transform;
            status = Ui.Label(wt, "Status", "", Theme.Display, L.Small, Theme.Hex("#f3e3c0"), TextAnchor.MiddleLeft);
            status.rectTransform.At(18, 18, SW / 2 - 24, 30, 0, 0.5f);
            statusSub = Ui.Label(wt, "StatusSub", "", Theme.Name, L.Min, Theme.Hex("#cdb48c"), TextAnchor.MiddleLeft, FontStyle.Italic);
            statusSub.rectTransform.At(18, -16, SW / 2 - 24, 28, 0, 0.5f);
            statusSub.resizeTextForBestFit = true; statusSub.resizeTextMinSize = 14; statusSub.resizeTextMaxSize = L.Min;
            var split = Ui.Image(wt, "Split", Theme.Hex("#c99a4e", 0.35f));
            split.rectTransform.At(0, 0, 1.5f, WellH - 24);
            var peek = Ui.Image(wt, "Moves", new Color(0, 0, 0, 0.001f), null, true);
            peek.rectTransform.Place(new Vector2(0.5f, 0), new Vector2(1, 1), new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);
            var pb = peek.gameObject.AddComponent<UnityEngine.UI.Button>();
            pb.targetGraphic = peek;
            pb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); OpenMovesSheet(); });
            var mt = Ui.Label(peek.transform, "Title", Ui.Spaced(Lang.Upper(Lang.T("Moves")), 1), Theme.BodyBold, L.Min, Win.Gold, TextAnchor.MiddleLeft);
            mt.rectTransform.At(18, 18, SW / 2 - 60, 28, 0, 0.5f);
            var more = Ui.Picture(peek.transform, "Open", Theme.Icon("next"));
            more.color = Win.GoldHi;
            more.rectTransform.At(-14, 0, 22, 22, 1, 0.5f);
            movesPeek = Ui.Label(peek.transform, "Peek", "", Theme.Name, L.Min, Theme.Hex("#e6d6b8"), TextAnchor.MiddleLeft);
            movesPeek.rectTransform.At(18, -16, SW / 2 - 60, 28, 0, 0.5f);
            // the material balance along the well's foot
            var bar = Ui.Image(wt, "MaterialBar", Theme.Hex("#120b08"), Theme.Rounded);
            bar.rectTransform.At(0, 6, SW - 36, 4, 0.5f, 0);
            matFill = Ui.Image(bar.transform, "White", Theme.Hex("#e6d6b8"), Theme.Rounded).rectTransform;
            matFill.Place(new Vector2(0, 0), new Vector2(0.5f, 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
            // draw claims just above the well, at the left
            claimRow = Ui.Rect("Claims", root).At(12, wellY + WellH + 6, SW, 44, 0, 0);

            // the tools: stone plates with icon and name
            var t = root;
            takeBackBtn = Spectating ? Win.Plate(t, "LeaveWatch", Lang.T("Leave"), false, LeaveToMenu, 16, "exit")
                : Online ? Win.Plate(t, "Resign", Lang.T("Resign"), false, Resign, L.Min, "exit") : Win.Plate(t, "TakeBack", Lang.T("Undo"), false, TakeBack, L.Min, "undo");
            redoBtn = Online ? Win.Plate(t, "Draw", Lang.T("Offer draw"), false, DrawButton, L.Min, "swap") : Win.Plate(t, "Redo", Lang.T("Redo"), false, Redo, L.Min, "undo");
            if (!Online) redoBtn.transform.Find("Icon").localScale = new Vector3(-1, 1, 1);
            hintBtn = Win.Plate(t, "Hint", Lang.T("Hint"), false, Hint, L.Min, "bulb");
            hintBtn.gameObject.SetActive(!Hotseat && !Online);
            var flip = Win.Plate(t, "Flip", Lang.T("Flip"), false, () => { view.SetBottom(Piece.Other(view.Bottom)); PlaceBanners(); }, 16, "flip");
            var say = Online && !Spectating ? Win.Plate(t, "Phrases", Lang.T("Say"), false, TogglePhrases, 16, "chat") : null;
            if (Spectating) redoBtn.gameObject.SetActive(false);
            toolRow = Spectating ? new[] { takeBackBtn, flip }
                : Online ? new[] { takeBackBtn, redoBtn, say, flip } : Hotseat ? new[] { takeBackBtn, redoBtn, flip } : new[] { takeBackBtn, redoBtn, hintBtn, flip };
            LayoutTools();

            // hint / lesson caption over the top strip; the review strip over the tools
            hintBar = Ui.Panel(root, "HintCaption", Theme.Hex("#241912", 0.97f)).rectTransform;
            hintBar.At(0, topStripY, SW, stripH, 0.5f, 1);
            var ho = hintBar.GetComponent<UnityEngine.UI.Outline>();
            if (ho != null) ho.effectColor = Theme.Hex("#c99a4e", 0.6f);
            hintIcon = Ui.Picture(hintBar, "Icon", Theme.Icon("bulb"));
            hintIcon.color = Win.GoldHi;
            hintIcon.rectTransform.At(18, 0, 30, 30, 0, 0.5f);
            hintLabel = Ui.Label(hintBar, "Text", "", Theme.Name, L.Small, Theme.Hex("#e6d6b8"), TextAnchor.MiddleLeft);
            hintLabel.rectTransform.Fill(60, 6, 16, 6);
            hintLabel.horizontalOverflow = HorizontalWrapMode.Wrap;
            hintLabel.resizeTextForBestFit = true; hintLabel.resizeTextMinSize = 15; hintLabel.resizeTextMaxSize = L.Small;
            hintBar.gameObject.SetActive(false);

            reviewBar = Ui.Panel(root, "Review", Theme.Hex("#241912", 0.97f)).rectTransform;
            reviewBar.At(0, 12, SW, ToolH, 0.5f, 0);
            reviewPrev = Win.Plate(reviewBar, "Prev", "‹", false, () => ShowPly(timeline.ReviewPly - 1), 26);
            reviewPrev.GetComponent<RectTransform>().At(6, 0, 64, 64, 0, 0.5f);
            reviewLabel = Ui.Label(reviewBar, "Label", "", Theme.Name, L.Min, Theme.Hex("#e6d6b8"), TextAnchor.MiddleCenter);
            reviewLabel.rectTransform.At(76, 0, SW - 76 - 70 - 170, 60, 0, 0.5f);
            reviewLabel.horizontalOverflow = HorizontalWrapMode.Wrap;
            reviewLabel.resizeTextForBestFit = true; reviewLabel.resizeTextMinSize = 14; reviewLabel.resizeTextMaxSize = L.Min;
            reviewNext = Win.Plate(reviewBar, "Next", "›", false, () => ShowPly(timeline.ReviewPly + 1), 26);
            reviewNext.GetComponent<RectTransform>().At(-176, 0, 64, 64, 1, 0.5f);
            var back = Win.Plate(reviewBar, "ReturnToMatch", Lang.T("Live"), true, ReturnToMatch, L.Min, "play");
            back.GetComponent<RectTransform>().At(-6, 0, 160, 64, 1, 0.5f);
            reviewBar.gameObject.SetActive(false);

            // menus last, over everything
            menuPop = Ui.Panel(root, "MatchMenuItems", Theme.Hex("#241912", 0.98f)).rectTransform;
            var items = MenuItems();
            float mh = items.Length * 80 + 16, mw = 380;
            menuPop.At(-12, -TopH + 6, mw, mh, 1, 1);
            for (int i = 0; i < items.Length; i++)
            {
                var it = items[i];
                var b = Win.Plate(menuPop, "Item" + i, it.Item1, false, () => { menuPop.gameObject.SetActive(false); it.Item2(); }, 17);
                b.GetComponent<RectTransform>().At(0, -12 - i * 80, mw - 24, L.Touch, 0.5f, 1);
                if (it.Item1 == WatchToggleLabel) watchToggleBtn = b;
            }
            menuPop.gameObject.SetActive(false);
            if (Online && !Spectating)
            {
                float toolTop = -(Boot.Canvas.y - 12 - ToolH);
                BuildPhrasePop(root, new Vector2(-12, toolTop + 8), (SW - 30) / 2, 64, 16, true);
                BuildWatchChip(root, new Vector2(-88, -16));
            }
        }

        /// <summary>The title line (crown · mode), the opening under it, the match menu at the right.</summary>
        void CompactTop()
        {
            string head = puzzle != null ? (app.PuzzleDaily >= 0 && Puzzles.Daily(app.PuzzleDaily) == puzzle ? Lang.T("Puzzle of the day") : Lang.F("Puzzle {0}", Puzzles.IndexOf(puzzle) + 1))
                : mode == MatchMode.Lesson ? Lang.F("Lesson {0} · {1}", System.Array.IndexOf(Lessons.All, lesson) + 1, lesson.Title)
                : mode == MatchMode.Hotseat ? Lang.T("Same device") : mode == MatchMode.Training ? Lang.T("Custom position")
                : Online ? Lang.T(ov?.Kind == "queue" ? "Ranked Online" : "Play a Friend") + (ov != null ? " · " + ov.TcId : "") : null;
            var shade = Ui.Image(root, "TopShade", Color.white, Theme.Gradient(true, 0, Theme.Hex("#0b0c10", 0.85f), Theme.Hex("#0b0c10", 0)));
            shade.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, TopH));
            shade.Bleed();
            var brand = Ui.Label(root, "Brand", Ui.Spaced(head == null ? "CHESS CIVILIZATIONS" : Lang.Upper(head), 1), Theme.Display, 22, Win.GoldHi, TextAnchor.MiddleCenter);
            brand.rectTransform.At(0, -10, PW - 200, 34, 0.5f, 1);
            var mark = Ui.Picture(root, "Mark", Theme.Icon("crown"));
            mark.color = Win.GoldHi;
            mark.rectTransform.At(-Mathf.Min(brand.preferredWidth, PW - 200) / 2 - 16, -14, 24, 24, 0.5f, 1);
            openingLabel = Ui.Label(root, "Opening", "", Theme.Name, L.Min, Theme.Hex("#e6d6b8"), TextAnchor.MiddleCenter, FontStyle.Italic);
            openingLabel.rectTransform.At(0, -46, PW - 200, 28, 0.5f, 1);
            var menuBtn = Win.Plate(root, "MatchMenu", "", false, ToggleMatchMenu, L.Min, null);
            menuBtn.GetComponent<RectTransform>().At(-12, -8, 68, 64, 1, 1);
            var mi = Ui.Picture(menuBtn.transform, "Icon", Theme.Icon("menu"));
            mi.color = Win.GoldHi; mi.rectTransform.At(0, 0, 30, 30);
        }

        /// <summary>A player strip: banner, portrait, name, civilization · side, rank and captured pieces; turn tag and clock at the right.</summary>
        RectTransform CompactStrip(bool ai)
        {
            var civ = ai ? aiCiv : playerCiv;
            var side = ai ? Piece.Other(playerSide) : playerSide;
            var def = Catalog.Get(civ);
            var strip = Ui.Image(root, ai ? "AiStrip" : "PlayerStrip", Theme.Hex("#1c1511", 0.88f), Theme.Rounded, true);
            strip.rectTransform.At(0, 0, SW, stripH, 0.5f, 1);
            var so = strip.gameObject.AddComponent<UnityEngine.UI.Outline>();
            so.effectColor = Theme.Hex("#c99a4e", 0.35f); so.effectDistance = new Vector2(1, -1);
            var flag = Ui.Picture(strip.transform, "Flag", Theme.Banner(civ));
            flag.rectTransform.At(8, 0, 48, stripH - 10, 0, 0.5f);
            float ring = Mathf.Min(76, stripH - 12);
            var rg = Ui.Image(strip.transform, "Ring", Theme.Hex("#c9a35a"), Theme.Circle);
            rg.rectTransform.At(62, 0, ring, ring, 0, 0.5f);
            var mask = Ui.Image(rg.transform, "Mask", Theme.Hex("#241614"), Theme.Circle);
            mask.rectTransform.Fill(3, 3, 3, 3);
            mask.gameObject.AddComponent<UnityEngine.UI.Mask>().showMaskGraphic = true;
            var face = Ui.Image(mask.transform, "Face", Color.white, ai || Spectating || Store.Profile.avatar == 0 || Store.Profile.Civ != civ ? Theme.Piece(civ, side, PieceType.King, "bust/") : Theme.Avatar(civ, Store.Profile.avatar));
            face.rectTransform.Fill();
            float tx = 62 + ring + 14;

            // right column: the clock on top (clocked games), the turn tag beside it or alone at the top right
            var clk = Ui.Label(strip.transform, "Clock", "", Theme.Display, 32, Win.Ivory, TextAnchor.MiddleRight);
            clk.rectTransform.At(-14, -6, 120, 42, 1, 1);
            clk.gameObject.SetActive(clocked);
            if (ai) aiClock = clk; else playerClock = clk;
            var turn = Ui.Label(strip.transform, "Turn", "", Theme.BodyBold, L.Min, Win.GoldHi, TextAnchor.MiddleRight);
            turn.rectTransform.At(clocked ? -142 : -14, -14, 130, 26, 1, 1);
            if (ai) aiFlag = turn; else playerFlag = turn;
            float rightW = clocked ? 286 : 150;

            string name = !ai ? BottomName
                : Online ? OpponentName : Hotseat ? Lang.T("Guest") : mode == MatchMode.Lesson ? Lang.T(puzzle != null ? "Defender" : "Lesson") : Lang.T(def.AiNames[(int)level]);
            bool three = stripH >= 96;
            float line = three ? 27 : 32, y0 = three ? line : line / 2;
            var n = Ui.Label(strip.transform, "Name", Ui.Track(Lang.Upper(name), 0.06f), Theme.Display, L.Small, Win.Ivory, TextAnchor.MiddleLeft);
            n.rectTransform.At(tx, y0, SW - tx - rightW, 30, 0, 0.5f);
            string meta = $"{Lang.T(def.Name)} · {Lang.T(side == Side.White ? "White" : "Black")}";
            if (Hotseat) meta = Lang.T(ai ? "Guest" : "Profile") + " · " + meta;
            else if (ai && VsAi) meta += " · " + Lang.F("Lv {0}", aiLevel);
            var m = Ui.Label(strip.transform, "Meta", meta, Theme.Name, L.Min, Win.Muted, TextAnchor.MiddleLeft);
            m.rectTransform.At(tx, y0 - line, SW - tx - 16, 26, 0, 0.5f);

            // last line: rank and the pieces this side took (+ the material lead)
            float y3 = three ? -line : -line / 2 - 30;
            float cx = tx;
            if (three)
            {
                var titleId = ai || Spectating ? AiRank[(int)level] : Store.Profile.RankOf(civ).titleId;
                var title = Catalog.Title(titleId);
                var ins = Ui.Picture(strip.transform, "Insignia", Theme.Art("Ranks/" + title.Id));
                ins.rectTransform.At(tx - 2, y3, 28, 28, 0, 0.5f);
                var rn = Ui.Label(strip.transform, "Rank", Ui.Spaced(Lang.Upper(Lang.T(title.Name)), 1), Theme.BodyBold, L.Min, Win.GoldHi, TextAnchor.MiddleLeft);
                rn.rectTransform.At(tx + 30, y3, 150, 24, 0, 0.5f);
                cx = tx + 30 + Mathf.Min(150, rn.preferredWidth) + 16;
            }
            else y3 = -line / 2;
            var icons = Ui.Rect("Captured", strip.transform).At(cx, three ? y3 : y3, SW - cx - 70, 26, 0, 0.5f);
            if (!three) icons.gameObject.SetActive(false);
            var diff = Ui.Label(strip.transform, "Lead", "", Theme.BodyBold, L.Min, Theme.Hex("#f3e3c0"), TextAnchor.MiddleRight);
            diff.rectTransform.At(-14, three ? y3 : -line / 2, 56, 26, 1, 0.5f);
            if (side == Side.White) { capIconsW = icons; capturedW = diff; } else { capIconsB = icons; capturedB = diff; }
            return strip.rectTransform;
        }

        /// <summary>The strip of the side at the top of the board goes above it.</summary>
        void PlaceStrips()
        {
            bool playerBottom = view.Bottom == playerSide;
            aiBanner.anchoredPosition = new Vector2(0, playerBottom ? topStripY : bottomStripY);
            playerBanner.anchoredPosition = new Vector2(0, playerBottom ? bottomStripY : topStripY);
        }

        /// <summary>The shown tools share the row's width.</summary>
        void LayoutUprightTools()
        {
            int n = 0;
            foreach (var b in toolRow) if (b != null && b.gameObject.activeSelf) n++;
            if (n == 0) return;
            float w = (SW - (n - 1) * 10) / n, x = 12;
            foreach (var b in toolRow)
            {
                if (b == null || !b.gameObject.activeSelf) continue;
                b.GetComponent<RectTransform>().At(x, 12, w, ToolH, 0, 0);
                x += w + 10;
            }
        }

        /// <summary>The latest moves in the well ("12. Nf3 Nc6").</summary>
        void PeekMoves()
        {
            if (movesPeek == null) return;
            var h = board.History;
            if (h.Count == 0) { movesPeek.text = $"<i>{Lang.T("No moves yet")}</i>"; return; }
            int last = (h.Count - 1) / 2;
            string row(int r) => $"{r + 1}. {h[r * 2].San}" + (r * 2 + 1 < h.Count ? " " + h[r * 2 + 1].San : "");
            movesPeek.text = last > 0 && h.Count % 2 == 1 ? row(last - 1) + "  " + row(last) : row(last);
        }

        // ───────── the move history sheet ─────────
        void OpenMovesSheet()
        {
            if (movesScrim != null) return;
            var body = Phone.Sheet(root, Lang.T("Move history"), 10 * MoveGap + 110, CloseMovesSheet);
            movesScrim = (RectTransform)body.parent.parent;
            moves = Ui.Label(body, "Moves", "", Theme.Name, L.Body, Theme.Hex("#e6d6b8"), TextAnchor.UpperLeft);
            moves.rectTransform.Fill();
            moveGrid = Ui.Rect("MoveGrid", body).Fill();
            FillMoves(false);
        }

        void CloseMovesSheet()
        {
            if (movesScrim != null) Object.Destroy(movesScrim.gameObject);
            movesScrim = null; moveGrid = null; moves = null;
        }

        float MoveCellH => Compact ? 52 : CellH;
        float MoveGap => Compact ? 58 : LineGap;
    }
}
