// Match screen, phone layout (unity/PHONE-LAYOUT.md): the board fills the safe height on the left;
// on the right, top to bottom: the opponent's strip, the status, the hint / review strip, captured
// material, draw claims, a row of icon tools (names on a long press), the player's strip. The move
// history opens as a bottom sheet. The civilization banners are left out: the board needs the width.
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public partial class GameScreen
    {
        public override bool SupportsCompact => true;

        const float CBoard = 576, ColX = L.Gutter + CBoard + 16, ColW = Boot.CompactW - ColX - L.Gutter, StripH = 84;
        RectTransform column, movesScrim;

        /// <summary>The board's square on the left, full height.</summary>
        void CompactFrame()
        {
            boardHolder = Ui.Rect("BoardHolder", root).At(L.Gutter, 0, CBoard, CBoard, 0, 0.5f);
            column = Ui.Rect("Column", root);
            column.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), new Vector2(ColX, 0), new Vector2(ColW, -2 * L.Gutter));
        }

        void CompactPanel()
        {
            var c = column;
            aiBanner = CompactStrip(true);
            playerBanner = CompactStrip(false);
            aiStrip = aiBanner; playerStrip = playerBanner;

            // status: the big line and the detail under it
            status = Ui.Label(c, "Status", "", Theme.Display, 26, Theme.Hex("#f3e3c0"), TextAnchor.MiddleLeft);
            status.rectTransform.At(8, -StripH - 18, ColW - 16, 34, 0, 1);
            statusSub = Ui.Label(c, "StatusSub", "", Theme.Name, L.Small, Theme.Hex("#cdb48c"), TextAnchor.MiddleLeft, FontStyle.Italic);
            statusSub.rectTransform.At(8, -StripH - 50, ColW - 16, 28, 0, 1);
            statusSub.resizeTextForBestFit = true; statusSub.resizeTextMinSize = L.Min; statusSub.resizeTextMaxSize = L.Small;

            // hint / refusal caption and the review strip share one place
            const float barY = -StripH - 74, barH = 62;
            hintBar = Ui.Panel(c, "HintCaption", Theme.Hex("#241912", 0.95f)).rectTransform;
            hintBar.At(0, barY, ColW, barH, 0, 1);
            hintIcon = Ui.Picture(hintBar, "Icon", Theme.Icon("bulb"));
            hintIcon.color = Win.GoldHi;
            hintIcon.rectTransform.At(14, 0, 26, 26, 0, 0.5f);
            hintLabel = Ui.Label(hintBar, "Text", "", Theme.Name, L.Small, Theme.Hex("#e6d6b8"), TextAnchor.MiddleLeft);
            hintLabel.rectTransform.Fill(50, 4, 12, 4);
            hintLabel.horizontalOverflow = HorizontalWrapMode.Wrap;
            hintLabel.resizeTextForBestFit = true; hintLabel.resizeTextMinSize = L.Min; hintLabel.resizeTextMaxSize = L.Small;
            hintBar.gameObject.SetActive(false);

            reviewBar = Ui.Panel(c, "Review", Theme.Hex("#241912", 0.95f)).rectTransform;
            reviewBar.At(0, barY, ColW, barH, 0, 1);
            reviewPrev = Phone.IconButton(reviewBar, "Prev", "undo", Lang.T("Previous move"), () => ShowPly(timeline.ReviewPly - 1), 58);
            reviewPrev.GetComponent<RectTransform>().At(2, 0, 58, 58, 0, 0.5f);
            reviewLabel = Ui.Label(reviewBar, "Label", "", Theme.Name, L.Small, Theme.Hex("#e6d6b8"), TextAnchor.MiddleCenter);
            reviewLabel.rectTransform.At(66, 0, ColW - 66 - 64 - 200, 56, 0, 0.5f);
            reviewLabel.resizeTextForBestFit = true; reviewLabel.resizeTextMinSize = L.Min; reviewLabel.resizeTextMaxSize = L.Small;
            reviewNext = Phone.IconButton(reviewBar, "Next", "undo", Lang.T("Next move"), () => ShowPly(timeline.ReviewPly + 1), 58);
            reviewNext.transform.Find("Icon").localScale = new Vector3(-1, 1, 1);
            reviewNext.GetComponent<RectTransform>().At(-202, 0, 58, 58, 1, 0.5f);
            var back = Win.Plate(reviewBar, "ReturnToMatch", Lang.T("Live"), true, ReturnToMatch, 18, "play");
            back.GetComponent<RectTransform>().At(-4, 0, 190, 56, 1, 0.5f);
            reviewBar.gameObject.SetActive(false);

            // captured material and the balance bar
            float capY = barY - barH - 10;
            capturedW = CapRow(c, Lang.T("White"), 8, capY, ColW - 16, out capIconsW);
            capturedB = CapRow(c, Lang.T("Black"), 8, capY - 32, ColW - 16, out capIconsB);
            var bar = Ui.Image(c, "MaterialBar", Theme.Hex("#120b08"), Theme.Rounded);
            bar.rectTransform.At(8, capY - 66, ColW - 16, 5, 0, 1);
            matFill = Ui.Image(bar.transform, "White", Theme.Hex("#e6d6b8"), Theme.Rounded).rectTransform;
            matFill.Place(new Vector2(0, 0), new Vector2(0.5f, 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
            claimRow = Ui.Rect("Claims", c).Place(new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, capY - 80), new Vector2(ColW, 44));

            // the tools: icon buttons with thumb-sized hit areas; their names show on a long press
            takeBackBtn = Spectating ? Phone.IconButton(c, "LeaveWatch", "exit", Lang.T("Leave"), LeaveToMenu)
                : Online ? Phone.IconButton(c, "Resign", "exit", Lang.T("Resign"), Resign) : Phone.IconButton(c, "TakeBack", "undo", Lang.T("Undo"), TakeBack);
            redoBtn = Online ? Phone.IconButton(c, "Draw", "swap", Lang.T("Offer draw"), DrawButton) : Phone.IconButton(c, "Redo", "undo", Lang.T("Redo"), Redo);
            if (!Online) redoBtn.transform.Find("Icon").localScale = new Vector3(-1, 1, 1);
            hintBtn = Phone.IconButton(c, "Hint", "bulb", Lang.T("Hint"), Hint);
            hintBtn.gameObject.SetActive(!Hotseat && !Online);
            var flip = Phone.IconButton(c, "Flip", "flip", Lang.T("Flip"), () => { view.SetBottom(Piece.Other(view.Bottom)); PlaceBanners(); });
            var hist = Phone.IconButton(c, "Moves", "edit", Lang.T("Move history"), OpenMovesSheet);
            var menu = Phone.IconButton(c, "MatchMenu", "menu", Lang.T("Menu"), ToggleMatchMenu);
            var say = Online && !Spectating ? Phone.IconButton(c, "Phrases", "chat", Lang.T("Quick messages"), TogglePhrases) : null;
            if (Spectating) redoBtn.gameObject.SetActive(false);
            var tools = Spectating ? new[] { takeBackBtn, flip, hist, menu }
                : Online ? new[] { takeBackBtn, redoBtn, say, flip, hist, menu } : Hotseat ? new[] { takeBackBtn, redoBtn, flip, hist, menu } : new[] { takeBackBtn, redoBtn, hintBtn, flip, hist, menu };
            float toolTop = -(CBoard - StripH - 10 - L.Touch);   // just above the player's strip
            float gap = Mathf.Min(18, (ColW - tools.Length * L.Touch) / (tools.Length - 1));
            for (int i = 0; i < tools.Length; i++) tools[i].GetComponent<RectTransform>().At(i * (L.Touch + gap), toolTop, L.Touch, L.Touch, 0, 1);

            // the match menu above the tools, at the right
            menuPop = Ui.Panel(c, "MatchMenuItems", Theme.Hex("#241912", 0.98f)).rectTransform;
            var items = MenuItems();
            float mh = items.Length * 80 + 12, mw = Online && !Spectating ? 420 : 320;
            menuPop.At(0, toolTop + 8 + mh, mw, mh, 1, 1);
            for (int i = 0; i < items.Length; i++)
            {
                var it = items[i];
                var b = Win.Plate(menuPop, "Item" + i, it.Item1, false, () => { menuPop.gameObject.SetActive(false); it.Item2(); }, 18);
                b.GetComponent<RectTransform>().At(0, -10 - i * 80, mw - 24, L.Touch, 0.5f, 1);
                if (it.Item1 == WatchToggleLabel) watchToggleBtn = b;
            }
            menuPop.gameObject.SetActive(false);
            if (Online && !Spectating)
            {
                BuildPhrasePop(c, new Vector2(0, toolTop + 8), 230, L.Touch, 18, true);
                BuildWatchChip(c, new Vector2(0, toolTop - (L.Touch - 40) / 2));   // right end of the tool row
            }
        }

        /// <summary>A player strip: portrait, name, civilization · side, turn flag and clock.</summary>
        RectTransform CompactStrip(bool ai)
        {
            var civ = ai ? aiCiv : playerCiv;
            var side = ai ? Piece.Other(playerSide) : playerSide;
            var def = Catalog.Get(civ);
            var strip = Ui.Image(column, ai ? "AiStrip" : "PlayerStrip", Theme.Hex("#1c1511", 0.9f), Theme.Rounded, true);
            strip.rectTransform.At(0, 0, ColW, StripH, 0, 1);
            var edge = Ui.Image(strip.transform, "Edge", Theme.Hex(def.Primary));
            edge.rectTransform.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), Vector2.zero, new Vector2(6, 0));
            var ring = Ui.Image(strip.transform, "Ring", Theme.Hex("#c9a35a"), Theme.Circle);
            ring.rectTransform.At(16, 0, 64, 64, 0, 0.5f);
            var mask = Ui.Image(ring.transform, "Mask", Theme.Hex("#241614"), Theme.Circle);
            mask.rectTransform.Fill(2.5f, 2.5f, 2.5f, 2.5f);
            mask.gameObject.AddComponent<UnityEngine.UI.Mask>().showMaskGraphic = true;
            var face = Ui.Image(mask.transform, "Face", Color.white, ai || Spectating || Store.Profile.avatar == 0 || Store.Profile.Civ != civ ? Theme.Piece(civ, side, PieceType.King, "bust/") : Theme.Avatar(civ, Store.Profile.avatar));
            face.rectTransform.Fill();
            string name = !ai ? BottomName
                : Online ? OpponentName : Hotseat ? Lang.T("Guest") : mode == MatchMode.Lesson ? Lang.T(puzzle != null ? "Defender" : "Lesson") : Lang.T(def.AiNames[(int)level]);
            var n = Ui.Label(strip.transform, "Name", name, Theme.Name, 26, Win.Ivory, TextAnchor.MiddleLeft, FontStyle.Bold);
            n.rectTransform.At(94, 14, ColW - 94 - 170, 34, 0, 0.5f);
            n.resizeTextForBestFit = true; n.resizeTextMinSize = L.Min; n.resizeTextMaxSize = 26;
            var m = Ui.Label(strip.transform, "Meta", $"{Lang.T(def.Name)} · {Lang.T(side == Side.White ? "White" : "Black")}", Theme.Name, L.Small, Win.Muted, TextAnchor.MiddleLeft);
            m.rectTransform.At(94, -18, ColW - 94 - 170, 28, 0, 0.5f);
            var turn = Ui.Label(strip.transform, "Turn", "", Theme.BodyBold, L.Min, Win.GoldHi, TextAnchor.MiddleRight);
            turn.rectTransform.At(-16, clocked ? 22 : 0, 160, 24, 1, 0.5f);
            if (ai) aiFlag = turn; else playerFlag = turn;
            var clk = Ui.Label(strip.transform, "Clock", "", Theme.Display, 32, Win.Ivory, TextAnchor.MiddleRight);
            clk.rectTransform.At(-16, -12, 160, 40, 1, 0.5f);
            clk.gameObject.SetActive(clocked);
            if (ai) aiClock = clk; else playerClock = clk;
            return strip.rectTransform;
        }

        /// <summary>The strip of the side at the top of the board goes at the top of the column.</summary>
        void PlaceStrips()
        {
            bool playerBottom = view.Bottom == playerSide;
            var top = new Vector2(0, 0);
            var bottom = new Vector2(0, -(CBoard - StripH));
            aiBanner.anchoredPosition = playerBottom ? top : bottom;
            playerBanner.anchoredPosition = playerBottom ? bottom : top;
        }

        // ───────── the move history sheet ─────────
        void OpenMovesSheet()
        {
            if (movesScrim != null) return;
            var body = Phone.Sheet(root, Lang.T("Move history"), 5 * MoveGap + 110, CloseMovesSheet);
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
