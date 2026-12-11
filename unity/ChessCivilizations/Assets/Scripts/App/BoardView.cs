// The board on screen: painted board image (frame + squares), emblem, coordinates, square
// highlights, the civilization pieces, click and drag input, move animation and flipping.
// It holds no rules: legality comes from the delegates set by the game screen.
using System;
using System.Collections;
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.EventSystems;

namespace ChessCiv.App
{
    public class BoardView : MonoBehaviour
    {
        const float FrameRatio = 80f / 1024f;     // frame thickness in the board images

        // delegates
        public Func<int, bool> CanSelect;
        public Func<int, List<Move>> Targets;
        public Action<int, int> OnMoveRequest;
        public Action<int, int> OnIllegal;   // a refused move: from, to
        public Action<int> OnSelect;

        RectTransform frameRt, grid, piecesLayer;
        readonly UnityEngine.UI.Image[] tints = new UnityEngine.UI.Image[64];
        readonly UnityEngine.UI.Image[] dots = new UnityEngine.UI.Image[64];
        readonly RectTransform[] squares = new RectTransform[64];
        readonly Dictionary<int, RectTransform> pieces = new Dictionary<int, RectTransform>();
        readonly List<UnityEngine.UI.Text> fileLabels = new List<UnityEngine.UI.Text>(), rankLabels = new List<UnityEngine.UI.Text>();
        string pieceSet;
        Side bottom = Side.White;
        float cell;
        int selected = -1, lastFrom = -1, lastTo = -1, checkSq = -1, hintFrom = -1, hintTo = -1;
        bool interactive;
        public bool ShowLegal = true;

        static readonly Color LastTint = new Color(0.84f, 0.80f, 0.70f, 0.32f);
        static readonly Color SelectTint = new Color(0.95f, 0.83f, 0.53f, 0.52f);   // web: --mark-select at 52 %
        static readonly Color CheckTint = new Color(0.86f, 0.25f, 0.22f, 0.62f);
        static readonly Color HintTint = new Color(0.47f, 0.80f, 0.63f, 0.42f);

        // keyboard play (as the web board): the board is selectable; arrows move a square cursor, Enter / Space picks and moves
        int cursor = -1;
        UnityEngine.UI.Image cursorRing;
        RectTransform selectRing;
        /// <summary>The board that has the keyboard focus, if any.</summary>
        public static BoardView Focused
        {
            get
            {
                var go = EventSystem.current != null ? EventSystem.current.currentSelectedGameObject : null;
                return go != null ? go.GetComponent<BoardView>() : null;
            }
        }

        public static BoardView Create(Transform parent, float size, string boardId, string pieceSet, Side bottomSide)
        {
            var root = Ui.Rect("Board", parent);
            root.At(0, 0, size, size);
            var view = root.gameObject.AddComponent<BoardView>();
            view.Build(size, boardId, pieceSet, bottomSide);
            return view;
        }

        void Build(float size, string boardId, string set, Side bottomSide)
        {
            pieceSet = set; bottom = bottomSide;
            frameRt = (RectTransform)transform;
            bool classic = boardId == Looks.Classic;
            var def = classic ? null : Catalog.Board(boardId);

            float frame = size * FrameRatio;
            cell = (size - 2 * frame) / 8f;
            UnityEngine.UI.Image art;
            if (classic)
            {
                // classic board: warm maple and walnut squares in a plain dark-wood frame (as the web game)
                art = Ui.Image(frameRt, "Art", Color.white, Theme.Gradient(true, 0, Theme.Hex("#5a3d28"), Theme.Hex("#3e2a1c"), Theme.Hex("#4e3523")));
                art.rectTransform.Fill();
                var rim = Ui.Image(frameRt, "Rim", Theme.Hex("#8a6a45"));
                rim.rectTransform.Fill(frame - 2, frame - 2, frame - 2, frame - 2);
                var sqs = Ui.Rect("Squares", frameRt).Fill(frame, frame, frame, frame);
                for (int r = 0; r < 8; r++)
                    for (int f = 0; f < 8; f++)
                    {
                        bool light = (r + f) % 2 == 1;
                        var q = Ui.Image(sqs, "C", Theme.Hex(light ? ((r * 3 + f) % 4 == 0 ? "#e8d0a2" : "#f0dcb4") : ((r + f * 3) % 4 == 0 ? "#a67850" : "#b5865c")));
                        q.rectTransform.Place(Vector2.zero, Vector2.zero, Vector2.zero, new Vector2(f * cell, r * cell), new Vector2(cell, cell));
                    }
            }
            else
            {
                art = Ui.Image(frameRt, "Art", Color.white, Theme.Board(boardId));
                art.rectTransform.Fill();
            }
            var shadow = art.gameObject.AddComponent<UnityEngine.UI.Shadow>();
            shadow.effectColor = new Color(0, 0, 0, 0.5f); shadow.effectDistance = new Vector2(0, -8);

            grid = Ui.Rect("Grid", frameRt).Fill(frame, frame, frame, frame);

            if (def != null && def.Emblem)
            {
                var em = Ui.Picture(frameRt, "Emblem", Theme.BoardEmblem(boardId));
                em.rectTransform.Place(new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0.5f, 0.5f), new Vector2(0, frame * 0.5f), new Vector2(frame * 1.2f, frame * 0.5f));
            }
            var ink = Theme.Hex(classic ? "#e6d3ae" : def.Ink);
            for (int i = 0; i < 8; i++)
            {
                var f = Ui.Label(frameRt, "File" + i, "", Theme.BodyBold, Mathf.RoundToInt(frame * 0.36f), ink, TextAnchor.MiddleCenter);
                f.rectTransform.Place(new Vector2(0, 0), new Vector2(0, 0), new Vector2(0.5f, 0.5f), new Vector2(frame + cell * (i + 0.5f), frame * 0.5f), new Vector2(cell, frame));
                fileLabels.Add(f);
                var r = Ui.Label(frameRt, "Rank" + i, "", Theme.BodyBold, Mathf.RoundToInt(frame * 0.36f), ink, TextAnchor.MiddleCenter);
                r.rectTransform.Place(new Vector2(0, 0), new Vector2(0, 0), new Vector2(0.5f, 0.5f), new Vector2(frame * 0.5f, frame + cell * (i + 0.5f)), new Vector2(frame, cell));
                rankLabels.Add(r);
            }

            for (int s = 0; s < 64; s++)
            {
                var sqImg = Ui.Image(grid, "Sq" + Sq.Name(s), new Color(0, 0, 0, 0), null, true);
                squares[s] = sqImg.rectTransform;
                var input = sqImg.gameObject.AddComponent<SquareInput>();
                input.View = this; input.Square = s;
                tints[s] = Ui.Image(sqImg.transform, "Tint", new Color(0, 0, 0, 0));
                tints[s].rectTransform.Fill();
                dots[s] = Ui.Image(sqImg.transform, "Dot", new Color(0, 0, 0, 0), Theme.Circle);
                dots[s].rectTransform.At(0, 0, cell * 0.28f, cell * 0.28f);
            }
            // the selected square's two-tone ring (web: inset 3 px dark metal, then 2 px of the select gold), under the pieces
            selectRing = Ui.Rect("SelectRing", grid);
            foreach (var (inset, width, color) in new[] { (0f, 3f, new Color(0.43f, 0.3f, 0.12f, 0.9f)), (3f, 2f, new Color(0.95f, 0.83f, 0.53f, 1)) })
                for (int e = 0; e < 4; e++)
                {
                    var bar = Ui.Image(selectRing, "Edge", color).rectTransform;
                    bool horizontal = e < 2;
                    bar.anchorMin = new Vector2(horizontal ? 0 : e == 2 ? 0 : 1, horizontal ? (e == 0 ? 1 : 0) : 0);
                    bar.anchorMax = new Vector2(horizontal ? 1 : e == 2 ? 0 : 1, horizontal ? (e == 0 ? 1 : 0) : 1);
                    bar.pivot = new Vector2(horizontal ? 0.5f : e == 2 ? 0 : 1, horizontal ? (e == 0 ? 1 : 0) : 0.5f);
                    bar.anchoredPosition = horizontal ? new Vector2(0, e == 0 ? -inset : inset) : new Vector2(e == 2 ? inset : -inset, 0);
                    bar.sizeDelta = horizontal ? new Vector2(-2 * inset, width) : new Vector2(width, -2 * inset - 2 * width);
                }
            selectRing.gameObject.SetActive(false);
            piecesLayer = Ui.Rect("Pieces", grid).Fill();
            cursorRing = Ui.Image(grid, "Cursor", Theme.Hex("#f0c66a"), Theme.Rounded);
            var ring = cursorRing.gameObject.AddComponent<UnityEngine.UI.Outline>();
            ring.effectColor = Theme.Hex("#f0c66a"); ring.effectDistance = new Vector2(2, -2);
            cursorRing.color = new Color(0.94f, 0.78f, 0.42f, 0.16f);
            cursorRing.gameObject.SetActive(false);
            // selectable for Tab / arrow focus; the board moves its own cursor, so uGUI navigation stays off it
            var sel = frameRt.gameObject.AddComponent<UnityEngine.UI.Selectable>();
            sel.transition = UnityEngine.UI.Selectable.Transition.None;
            sel.navigation = new UnityEngine.UI.Navigation { mode = UnityEngine.UI.Navigation.Mode.None };
            Layout();
        }

        Vector2 CellCenter(int s)
        {
            int f = Sq.File(s), r = Sq.Rank(s);
            int col = bottom == Side.White ? f : 7 - f;
            int row = bottom == Side.White ? r : 7 - r;           // row 0 at the bottom
            return new Vector2((col + 0.5f) * cell, (row + 0.5f) * cell);
        }

        void Layout()
        {
            for (int s = 0; s < 64; s++)
                squares[s].Place(Vector2.zero, Vector2.zero, new Vector2(0.5f, 0.5f), CellCenter(s), new Vector2(cell, cell));
            for (int i = 0; i < 8; i++)
            {
                fileLabels[i].text = ((char)('a' + (bottom == Side.White ? i : 7 - i))).ToString();
                rankLabels[i].text = (bottom == Side.White ? i + 1 : 8 - i).ToString();
            }
            foreach (var kv in pieces) kv.Value.anchoredPosition = CellCenter(kv.Key);
            PlaceCursor();
        }

        // ───────── keyboard ─────────
        void Update()
        {
            var es = EventSystem.current;
            if (es == null || !interactive) { if (cursorRing.gameObject.activeSelf) cursorRing.gameObject.SetActive(false); return; }
            int dx = 0, dy = 0;
            if (Input.GetKeyDown(KeyCode.UpArrow)) dy = 1;
            else if (Input.GetKeyDown(KeyCode.DownArrow)) dy = -1;
            else if (Input.GetKeyDown(KeyCode.LeftArrow)) dx = -1;
            else if (Input.GetKeyDown(KeyCode.RightArrow)) dx = 1;
            bool focused = es.currentSelectedGameObject == gameObject;
            // arrows with nothing focused (a match just began) go to the board; a modal keeps its focus
            if (!focused && (dx != 0 || dy != 0) && es.currentSelectedGameObject == null && !ModalOpen())
            {
                es.SetSelectedGameObject(gameObject);
                focused = true; dx = dy = 0;
            }
            if (Input.GetMouseButtonDown(0) || Input.touchCount > 0) { cursorRing.gameObject.SetActive(false); return; }
            if (!focused) { if (cursorRing.gameObject.activeSelf) cursorRing.gameObject.SetActive(false); return; }
            if (cursor < 0) cursor = selected >= 0 ? selected : (bottom == Side.White ? Sq.Parse("e2") : Sq.Parse("e7"));
            if (dx != 0 || dy != 0)
            {
                // screen directions: the board may be flipped
                int sx = bottom == Side.White ? dx : -dx, sy = bottom == Side.White ? dy : -dy;
                int f = Mathf.Clamp(Sq.File(cursor) + sx, 0, 7), r = Mathf.Clamp(Sq.Rank(cursor) + sy, 0, 7);
                cursor = r * 8 + f;
                Sfx.Play(SoundName.Select);
            }
            else if (Input.GetKeyDown(KeyCode.Return) || Input.GetKeyDown(KeyCode.KeypadEnter) || Input.GetKeyDown(KeyCode.Space))
                Click(cursor);
            cursorRing.gameObject.SetActive(true);
            PlaceCursor();
        }

        bool ModalOpen()
        {
            var boot = FindFirstObjectByType<Boot>();
            return boot != null && boot.ModalLayer.childCount > 0;
        }

        void PlaceCursor()
        {
            if (cursorRing == null || cursor < 0) return;
            cursorRing.rectTransform.Place(Vector2.zero, Vector2.zero, new Vector2(0.5f, 0.5f), CellCenter(cursor), new Vector2(cell - 4, cell - 4));
            cursorRing.transform.SetAsLastSibling();
        }

        /// <summary>Esc on a focused board drops the picked piece first (as the web board); true if it did.</summary>
        public bool CancelSelection()
        {
            if (selected < 0) return false;
            ClearSelection();
            return true;
        }

        public Side Bottom => bottom;
        public void SetBottom(Side s) { bottom = s; Layout(); Refresh(); }

        // ───────── pieces ─────────
        RectTransform MakePiece(int s, int piece)
        {
            var side = Core.Piece.SideOf(piece);
            var holder = Ui.Rect("P" + Sq.Name(s), piecesLayer);
            holder.Place(Vector2.zero, Vector2.zero, new Vector2(0.5f, 0.5f), CellCenter(s), new Vector2(cell, cell));
            var shadowImg = Ui.Image(holder, "Contact", new Color(0, 0, 0, 0.3f), Theme.Circle);
            shadowImg.rectTransform.Place(new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0.5f, 0.5f), new Vector2(0, cell * 0.075f), new Vector2(cell * 0.4f, cell * 0.07f));
            var img = Ui.Picture(holder, "Art", Theme.Piece(pieceSet, side, Core.Piece.Type(piece)));
            img.rectTransform.Fill();
            // ivory team: thin warm contour; charcoal team: faint light rim
            var o = img.gameObject.AddComponent<UnityEngine.UI.Outline>();
            o.effectColor = side == Side.White ? new Color(0.23f, 0.16f, 0.1f, 0.55f) : new Color(0.84f, 0.81f, 0.75f, 0.32f);
            o.effectDistance = new Vector2(0.8f, -0.8f);
            pieces[s] = holder;
            return holder;
        }

        public void SetPosition(ChessBoard b)
        {
            foreach (var kv in pieces) Destroy(kv.Value.gameObject);
            pieces.Clear();
            for (int s = 0; s < 64; s++) if (b[s] != 0) MakePiece(s, b[s]);
            selected = -1;
            Refresh();
        }

        public void ApplyMove(PlayedMove pm, ChessBoard after)
        {
            ClearSelection();
            if (pm.CapturedSquare >= 0 && pieces.TryGetValue(pm.CapturedSquare, out var victim))
            {
                pieces.Remove(pm.CapturedSquare);
                StartCoroutine(FadeOut(victim));
            }
            Slide(pm.Move.From, pm.Move.To);
            if (pm.RookFrom >= 0) Slide(pm.RookFrom, pm.RookTo);
            if (pm.PromotionType != PieceType.None && pieces.TryGetValue(pm.Move.To, out var pawn))
            {
                Destroy(pawn.gameObject);
                pieces.Remove(pm.Move.To);
                MakePiece(pm.Move.To, after[pm.Move.To]);
            }
        }

        void Slide(int from, int to)
        {
            if (!pieces.TryGetValue(from, out var p)) return;
            pieces.Remove(from);
            pieces[to] = p;
            p.SetAsLastSibling();
            if (Store.Settings.animations) StartCoroutine(SlideRoutine(p, CellCenter(to)));
            else p.anchoredPosition = CellCenter(to);
        }

        IEnumerator SlideRoutine(RectTransform p, Vector2 target)
        {
            Boot.KeepAwake(1f);
            Vector2 start = p.anchoredPosition;
            const float dur = 0.2f;
            for (float t = 0; t < dur; t += Time.unscaledDeltaTime)
            {
                if (p == null) yield break;
                float k = 1 - Mathf.Pow(1 - t / dur, 3);
                p.anchoredPosition = Vector2.LerpUnclamped(start, target, k);
                p.localScale = Vector3.one * (1 + 0.06f * Mathf.Sin(Mathf.PI * t / dur));
                yield return null;
            }
            if (p != null) { p.anchoredPosition = target; p.localScale = Vector3.one; }
        }

        IEnumerator FadeOut(RectTransform p)
        {
            var g = p.gameObject.AddComponent<CanvasGroup>();
            for (float t = 0; t < 0.22f; t += Time.unscaledDeltaTime)
            {
                if (p == null) yield break;
                g.alpha = 1 - t / 0.22f;
                p.localScale = Vector3.one * (1 - 0.2f * t / 0.22f);
                yield return null;
            }
            if (p != null) Destroy(p.gameObject);
        }

        // ───────── marks ─────────
        public void SetInteractive(bool v) { interactive = v; if (!v) ClearSelection(); }
        public void MarkState(int from, int to, int check) { lastFrom = from; lastTo = to; checkSq = check; hintFrom = hintTo = -1; Refresh(); if (check >= 0 && pieces.TryGetValue(check, out var k)) StartCoroutine(Flinch(k)); }
        public void ShowHint(int from, int to) { hintFrom = from; hintTo = to; Refresh(); }

        IEnumerator Flinch(RectTransform p)
        {
            for (float t = 0; t < 0.4f; t += Time.unscaledDeltaTime)
            {
                if (p == null) yield break;
                p.localRotation = Quaternion.Euler(0, 0, Mathf.Sin(t * 40f) * 4f * (1 - t / 0.4f));
                yield return null;
            }
            if (p != null) p.localRotation = Quaternion.identity;
        }

        void Refresh()
        {
            List<Move> targets = selected >= 0 && ShowLegal && Targets != null ? Targets(selected) : null;
            for (int s = 0; s < 64; s++)
            {
                Color c = new Color(0, 0, 0, 0);
                if (s == lastFrom || s == lastTo) c = LastTint;
                if (s == hintFrom || s == hintTo) c = HintTint;
                if (s == checkSq) c = CheckTint;
                if (s == selected) c = SelectTint;
                tints[s].color = c;
                dots[s].color = new Color(0, 0, 0, 0);
            }
            if (selectRing != null)
            {
                selectRing.gameObject.SetActive(selected >= 0);
                if (selected >= 0) selectRing.Place(Vector2.zero, Vector2.zero, new Vector2(0.5f, 0.5f), CellCenter(selected), new Vector2(cell, cell));
            }
            if (targets != null)
                foreach (var m in targets)
                {
                    bool light = Sq.IsLight(m.To);
                    var dot = dots[m.To];
                    dot.color = light ? new Color(0.1f, 0.1f, 0.12f, 0.35f) : new Color(0.95f, 0.92f, 0.85f, 0.45f);
                    dot.rectTransform.sizeDelta = m.IsCapture ? new Vector2(cell * 0.86f, cell * 0.86f) : new Vector2(cell * 0.28f, cell * 0.28f);
                    if (m.IsCapture) dot.color = new Color(dot.color.r, dot.color.g, dot.color.b, 0.22f);
                }
        }

        public void ClearSelection() { selected = -1; Refresh(); }

        // ───────── input ─────────
        public void Click(int s)
        {
            if (!interactive) return;
            if (selected >= 0)
            {
                foreach (var m in Targets(selected))
                    if (m.To == s) { int from = selected; ClearSelection(); OnMoveRequest?.Invoke(from, s); return; }
                if (s == selected) { ClearSelection(); return; }
            }
            if (CanSelect != null && CanSelect(s)) { selected = s; Refresh(); OnSelect?.Invoke(s); }
            else { int from = selected; ClearSelection(); if (from >= 0) OnIllegal?.Invoke(from, s); }
        }

        int dragFrom = -1;
        RectTransform dragPiece;
        public void BeginDrag(int s, PointerEventData e)
        {
            if (!interactive || CanSelect == null || !CanSelect(s) || !pieces.TryGetValue(s, out var p)) return;
            dragFrom = s; dragPiece = p;
            selected = s; Refresh(); OnSelect?.Invoke(s);
            p.SetAsLastSibling();
            p.localScale = Vector3.one * 1.12f;
        }

        public void Drag(PointerEventData e)
        {
            if (dragPiece == null) return;
            if (RectTransformUtility.ScreenPointToLocalPointInRectangle(grid, e.position, e.pressEventCamera, out var local))
                dragPiece.anchoredPosition = local + new Vector2(0, cell * (Boot.Compact ? 0.6f : 0.25f)) + grid.rect.size * grid.pivot;   // phones: lifted clear of the finger
        }

        public void EndDrag(PointerEventData e)
        {
            if (dragPiece == null) return;
            var p = dragPiece; int from = dragFrom;
            dragPiece = null; dragFrom = -1;
            p.localScale = Vector3.one;
            int to = -1;
            if (RectTransformUtility.ScreenPointToLocalPointInRectangle(grid, e.position, e.pressEventCamera, out var local))
            {
                local += grid.rect.size * grid.pivot;
                int col = Mathf.FloorToInt(local.x / cell), row = Mathf.FloorToInt(local.y / cell);
                if (col >= 0 && col < 8 && row >= 0 && row < 8)
                {
                    int f = bottom == Side.White ? col : 7 - col, r = bottom == Side.White ? row : 7 - row;
                    to = r * 8 + f;
                }
            }
            bool legal = false;
            if (to >= 0 && to != from) foreach (var m in Targets(from)) if (m.To == to) legal = true;
            // a legal drop stays where it was dropped, so the move does not jump back and slide again
            p.anchoredPosition = CellCenter(legal ? to : from);
            if (legal) { ClearSelection(); OnMoveRequest?.Invoke(from, to); }
            else if (to >= 0 && to != from) { ClearSelection(); OnIllegal?.Invoke(from, to); }
        }
    }

    /// <summary>Forwards pointer events of one square to the board.</summary>
    public class SquareInput : MonoBehaviour, IPointerDownHandler, IPointerClickHandler, IBeginDragHandler, IDragHandler, IEndDragHandler
    {
        public BoardView View;
        public int Square;
        bool dragged;
        // every press starts clean: a drag that ended on another square never gets the click that would reset the flag,
        // and the next click on this square was swallowed (the first click of a two-click move did nothing)
        public void OnPointerDown(PointerEventData e) => dragged = false;
        public void OnPointerClick(PointerEventData e) { if (!dragged) View.Click(Square); dragged = false; }
        public void OnBeginDrag(PointerEventData e) { dragged = true; View.BeginDrag(Square, e); }
        public void OnDrag(PointerEventData e) => View.Drag(e);
        public void OnEndDrag(PointerEventData e) => View.EndDrag(e);
    }
}
