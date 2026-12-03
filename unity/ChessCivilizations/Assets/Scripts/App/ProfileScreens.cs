// Player Profile window (PROFILE / APPEARANCE / YOUR ARMY) and Settings, in the shared window design (Window.cs).
// Changes are made on a draft and stored with Save Changes; a civilization's own boards and halls are
// only offered while playing it, then the shared ones (same rule as the web game).
using System.Linq;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public class ProfileScreen : ScreenBase
    {
        enum Mode { Profile, Appearance, Army }
        Mode mode = Mode.Profile;
        /// <summary>Set before showing the profile to open it on APPEARANCE (the menu's "Change").</summary>
        public static bool OpenOnAppearance;
        Profile draft;
        string error = "";
        /// <summary>The avatar picker under the portrait (opened by clicking the portrait or its edit button).</summary>
        bool avatarOpen;

        const float IdW = 340;

        public override void Build()
        {
            draft = JsonUtility.FromJson<Profile>(JsonUtility.ToJson(Store.Profile));
            if (OpenOnAppearance) mode = Mode.Appearance;
            OpenOnAppearance = false;
            Paint();
        }

        bool Dirty => JsonUtility.ToJson(draft) != JsonUtility.ToJson(Store.Profile);
        static string Two(int n) => n.ToString("00");

        void Paint()
        {
            Ui.Clear(root);
            var f = Win.Build(root, "Your identity. Your legacy.", "", "", Close, barTitle: "Player Profile");
            Head(f.Head);
            Win.Toggle(f.Aside, new[] { "Profile", "Appearance", "Your army" }, (int)mode, i => { mode = (Mode)i; Paint(); }, 196);

            Identity(f.Body);
            var main = Ui.Rect("Main", f.Body);
            main.Place(Vector2.zero, Vector2.one, new Vector2(0.5f, 0.5f), new Vector2(IdW / 2, 0), new Vector2(-IdW, 0));
            if (mode == Mode.Appearance) Appearance(main); else if (mode == Mode.Army) Army(main); else ProfileMode(main);
            if (avatarOpen) AvatarPicker(f.Body);

            // foot: status + actions
            if (error.Length > 0) Win.Status(f, error, "Fix the name to save your changes.", Theme.Danger);
            else if (Dirty) Win.Status(f, "Unsaved changes", "Save to keep them, or cancel to discard them.", Win.GoldHi);
            else if (mode == Mode.Appearance) Win.Status(f, "Your appearance is up to date", "Preview only. Your game progress stays unchanged.");
            else if (mode == Mode.Army) Win.Status(f, "Your army", "Every civilization plays by the same rules.");
            else Win.Status(f, "Your profile is up to date", "Statistics and history are recorded after every match.");
            var acts = Win.Actions(f, ("Cancel", false, Close), ("Save changes", true, Save));
            acts[1].interactable = Dirty;
            if (mode == Mode.Profile)
            {
                var reset = Ui.Button(f.Foot, "Reset", "RESET PROFILE", Ui.ButtonKind.Quiet, () => app.Confirm("Delete this profile and start again?", "Reset", () => { Store.ResetProfile(); app.Show(ScreenId.Onboarding); }), 15);
                reset.GetComponent<RectTransform>().At(-610, 0, 190, 40, 1, 0.5f);
            }
        }

        // ───────────────────────── identity column ─────────────────────────

        void Identity(RectTransform body)
        {
            var col = Ui.Rect("Identity", body);
            col.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), Vector2.zero, new Vector2(IdW, 0));
            var rule = Ui.Image(col, "Rule", Win.Line);
            rule.rectTransform.Place(new Vector2(1, 0), new Vector2(1, 1), new Vector2(1, 0.5f), Vector2.zero, new Vector2(1.5f, 0));

            var fr = draft.Frame;
            var frame = Ui.Image(col, "AvatarFrame", Color.white, Theme.Gradient(true, 8, Theme.Hex(fr.Hi), Theme.Hex(fr.Lo), Theme.Hex(fr.Hi)));
            frame.rectTransform.At(0, -34, 180, 180, 0.5f, 1);
            var av = Ui.Image(frame.transform, "Avatar", Color.white, Theme.Avatar(draft.Civ, draft.avatar));
            av.preserveAspect = false;
            av.rectTransform.Fill(5, 5, 5, 5);
            // clicking the portrait (or its pencil) opens the avatar picker
            var fb = frame.gameObject.AddComponent<Button>();
            fb.targetGraphic = frame;
            fb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); avatarOpen = !avatarOpen; Paint(); });
            EditBadge(col, "AvatarEdit", 88, -194, 34, () => { avatarOpen = !avatarOpen; Paint(); });
            // the username is edited right under the avatar
            Win.Caption(col, "PlayerLabel", "Player", 0, -230, IdW, TextAnchor.MiddleCenter);
            var input = Win.Field(col, "NameField", draft.username, "Commander name");
            input.GetComponent<RectTransform>().At(0, -254, 290, 56, 0.5f, 1);
            input.textComponent.alignment = TextAnchor.MiddleCenter;
            if (input.placeholder is Text ph) ph.alignment = TextAnchor.MiddleCenter;
            input.onValueChanged.AddListener(v => { draft.username = v; });
            input.onEndEdit.AddListener(v => { draft.username = v; error = ""; Paint(); });
            input.textComponent.rectTransform.Fill(40, 0, 40, 0);
            EditBadge(col, "NameEdit", 123, -266, 30, () => { input.Select(); input.ActivateInputField(); });
            var hint = Ui.Label(col, "Hint", "2–18 characters", Theme.Name, 15, error.Length > 0 ? Theme.Danger : Win.Muted, TextAnchor.MiddleCenter);
            hint.rectTransform.At(0, -314, IdW, 22, 0, 1);

            // rank card
            var card = Ui.Image(col, "Rank", Theme.Hex("#120d0a", 0.55f));
            card.rectTransform.At(0, -356, 290, 176, 0.5f, 1);
            var co = card.gameObject.AddComponent<Outline>();
            co.effectColor = Win.LineSoft; co.effectDistance = new Vector2(1, -1);
            var title = draft.Title;
            var insignia = Ui.Picture(card.transform, "Insignia", Theme.Art("Ranks/" + title.Id));
            insignia.rectTransform.At(16, -12, 58, 58, 0, 1);
            Win.Caption(card.transform, "RankLabel", "Current rank", 84, -22, 190);
            var rk = Ui.Label(card.transform, "RankName", Ui.Spaced(title.Name.ToUpperInvariant(), 1), Theme.Display, 26, Win.Ivory, TextAnchor.MiddleLeft);
            rk.rectTransform.At(84, -46, 190, 34, 0, 1);
            int start = Progression.XpForLevel(draft.Level), end = Progression.XpForLevel(draft.Level + 1);
            var lv = Ui.Label(card.transform, "Level", $"<size=13>L E V E L</size>   {Two(draft.Level)}", Theme.Display, 26, Win.Ivory, TextAnchor.MiddleLeft);
            lv.rectTransform.At(22, -96, 160, 32, 0, 1);
            var xp = Ui.Label(card.transform, "Xp", $"{draft.xp - start} <size=14>/ {end - start} XP</size>", Theme.Display, 20, Win.Text, TextAnchor.MiddleRight);
            xp.rectTransform.At(-22, -96, 150, 32, 1, 1);
            var bar = Ui.Image(card.transform, "XpBar", Theme.Hex("#0a0705"), Theme.Rounded);
            bar.rectTransform.At(0, -128, 246, 6, 0.5f, 1);
            var fill = Ui.Image(bar.transform, "Fill", Win.GoldHi, Theme.Rounded).rectTransform;
            fill.Place(Vector2.zero, new Vector2(Mathf.Clamp01((draft.xp - start) / (float)Mathf.Max(1, end - start)), 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
            // the number has its own fixed box (right-aligned, display figures) so the text never shifts
            var nextN = Ui.Label(card.transform, "NextXp", (end - draft.xp).ToString(), Theme.Display, 16, Win.GoldHi, TextAnchor.MiddleRight);
            nextN.rectTransform.At(22, -152, 40, 22, 0, 1);
            var next = Ui.Label(card.transform, "Next", "XP to next level", Theme.Name, 15, Win.Muted, TextAnchor.MiddleLeft);
            next.rectTransform.At(68, -152, 130, 22, 0, 1);
            var lv2 = Ui.Label(card.transform, "NextLevel", Ui.Spaced($"LEVEL {Two(draft.Level + 1)}", 1), Theme.BodyBold, 12, Win.Muted, TextAnchor.MiddleRight);
            lv2.rectTransform.At(-22, -152, 120, 22, 1, 1);

        }

        /// <summary>Window head: the civilization's banner, "Active civilization", its name and tag.</summary>
        void Head(RectTransform head)
        {
            var def = Catalog.Get(draft.Civ);
            var banner = Ui.Picture(head, "Banner", Theme.Banner(draft.Civ));
            banner.rectTransform.At(52, -2, 64, 104, 0, 0.5f);
            var k = Ui.Label(head, "CivKicker", Ui.Spaced("ACTIVE CIVILIZATION", 1), Theme.BodyBold, 15, Win.Gold, TextAnchor.MiddleLeft);
            k.rectTransform.At(140, 36, 520, 22, 0, 0.5f);
            var nm = Ui.Label(head, "CivName", Ui.Spaced(def.Name.ToUpperInvariant(), 1), Theme.Display, 44, Win.Ivory, TextAnchor.MiddleLeft);
            nm.rectTransform.At(138, 2, 640, 54, 0, 0.5f);
            var sh = nm.gameObject.AddComponent<Shadow>();
            sh.effectColor = new Color(0, 0, 0, 0.5f); sh.effectDistance = new Vector2(0, -2);
            var tg = Ui.Label(head, "CivTag", "◇  " + def.Tag, Theme.Name, 19, Win.GoldHi, TextAnchor.MiddleLeft);
            tg.rectTransform.At(140, -36, 520, 24, 0, 0.5f);
        }

        // ───────────────────────── your army ─────────────────────────

        void Army(RectTransform main)
        {
            var def = Catalog.Get(draft.Civ);
            float y = Win.SectionHead(main, def.Name, "Your army", def.Tag, -22);
            float cw = (1340 - 88 - 5 * 14) / 6f, ch = 470;
            PieceType[] order = { PieceType.King, PieceType.Queen, PieceType.Bishop, PieceType.Knight, PieceType.Rook, PieceType.Pawn };
            for (int i = 0; i < order.Length; i++)
            {
                int role = Catalog.RoleIndex(order[i]);
                var card = Ui.Image(main, "Piece" + Catalog.RoleNames[role], Theme.Hex("#120d0a", 0.45f));
                card.rectTransform.At(44 + i * (cw + 14), y, cw, ch, 0, 1);
                var o = card.gameObject.AddComponent<Outline>();
                o.effectColor = Win.LineSoft; o.effectDistance = new Vector2(1, -1);
                var glow = Ui.Image(card.transform, "Glow", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0), Theme.Hex(def.Primary, 0.35f)));
                glow.rectTransform.Fill();
                var pic = Ui.Picture(card.transform, "Art", Theme.Piece(draft.Civ, Side.White, order[i]));
                pic.rectTransform.At(0, -24, cw - 24, 330, 0.5f, 1);
                var r = Ui.Label(card.transform, "Role", Ui.Spaced(Catalog.RoleTitles[role].ToUpperInvariant(), 1), Theme.BodyBold, 13, Win.Gold, TextAnchor.MiddleCenter);
                r.rectTransform.At(0, -372, cw - 16, 20, 0.5f, 1);
                var n = Ui.Label(card.transform, "Name", def.Characters[role], Theme.Display, 20, Win.Ivory, TextAnchor.MiddleCenter);
                n.rectTransform.At(0, -398, cw - 16, 50, 0.5f, 1);
            }
        }

        // ───────────────────────── appearance studio ─────────────────────────

        void Appearance(RectTransform main)
        {
            float y = -16;
            var civs = Win.Well(main, "Civilizations");
            civs.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, y), new Vector2(-88, 84));
            float pw = (1340 - 88 - 16 - 30) / 4f;
            for (int i = 0; i < 4; i++)
            {
                var c = Catalog.Civs[i];
                var id = c.Id;
                bool sel = id == draft.Civ;
                var p = Win.Plate(civs.transform, "Civ" + c.Key, "", sel, () => SetCiv(id));
                p.GetComponent<RectTransform>().At(8 + i * (pw + 10), 0, pw, 68, 0, 0.5f);
                var flag = Ui.Picture(p.transform, "Flag", Theme.Banner(id));
                flag.rectTransform.At(30, 0, 38, 60, 0, 0.5f);
                var nm = Ui.Label(p.transform, "Name", Ui.Spaced(c.Name.ToUpperInvariant(), 1), Theme.Display, 22, sel ? Win.Ink : Win.Ivory, TextAnchor.LowerLeft);
                nm.rectTransform.At(82, 4, pw - 120, 28, 0, 0.5f);
                nm.rectTransform.pivot = new Vector2(0, 0);
                var tg = Ui.Label(p.transform, "Tag", c.Tag, Theme.Name, 15, sel ? Theme.Hex("#4a3214") : Theme.Hex("#bfae92"), TextAnchor.UpperLeft);
                tg.rectTransform.At(82, -2, pw - 120, 22, 0, 0.5f);
                tg.rectTransform.pivot = new Vector2(0, 1);
                if (sel)
                {
                    var tick = Ui.Picture(p.transform, "Mark", Theme.Icon("check"));
                    tick.color = Win.Ink;
                    tick.rectTransform.At(-14, 0, 20, 20, 1, 0.5f);
                }
                else
                {
                    var mark = Ui.Label(p.transform, "Mark", "◇", Theme.Name, 20, Win.Gold, TextAnchor.MiddleCenter);
                    mark.rectTransform.At(-14, 0, 24, 24, 1, 0.5f);
                }
            }

            float top = y - 98;
            // live preview (a little smaller) and the board list share one title line, top edge and bottom edge
            const float titleH = 40, stageW = 680, stageH = 340, frameTop = -titleH;
            float px = 44 + stageW + 30, pwid = 1340 - px - 44;
            var left = Ui.Rect("PreviewCol", main);
            left.Place(new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, 1), new Vector2(44, top), new Vector2(stageW, titleH + stageH));
            PickTitle(left, "Live preview", 0, "", stageW);
            var stage = Ui.Image(left, "Stage", Color.black, null, true);
            stage.rectTransform.Place(new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, frameTop), new Vector2(stageW, stageH));
            stage.gameObject.AddComponent<RectMask2D>();
            var so = stage.gameObject.AddComponent<Outline>();
            so.effectColor = Theme.Hex("#55432f"); so.effectDistance = new Vector2(1.5f, -1.5f);
            Ui.Cover(stage.transform, "Hall", Theme.Hall(draft.hallId), Color.white);
            var shade = Ui.Image(stage.transform, "Shade", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0.55f), new Color(0, 0, 0, 0.05f), new Color(0, 0, 0, 0.6f)));
            shade.rectTransform.Fill();
            var hn = Ui.Label(stage.transform, "HallName", Ui.Spaced(Catalog.Hall(draft.hallId).Name.ToUpperInvariant(), 1), Theme.Display, 20, Win.Ivory, TextAnchor.MiddleLeft);
            hn.rectTransform.At(20, -14, stageW - 40, 28, 0, 1);
            var holder = Ui.Rect("BoardHolder", stage.transform);
            holder.At(0, 2, 236, 236);
            var view = BoardView.Create(holder, 236, draft.boardId, draft.Civ, draft.Civ, Side.White);
            view.SetPosition(new ChessBoard());
            view.SetInteractive(false);
            var def = Catalog.Get(draft.Civ);
            var setName = Ui.Label(stage.transform, "SetName", $"{def.Name} collector's set", Theme.Name, 17, Win.Ivory, TextAnchor.MiddleLeft);
            setName.rectTransform.At(20, 16, 340, 24, 0, 0);
            var setTag = Ui.Label(stage.transform, "SetTag", "◇  " + def.Tag, Theme.Name, 17, Win.GoldHi, TextAnchor.MiddleRight);
            setTag.rectTransform.At(-20, 16, 340, 24, 1, 0);

            // boards (the avatar is chosen on the portrait): the civilization's own boards first, then the shared one
            var pick = Ui.Rect("Pickers", main);
            pick.Place(new Vector2(0, 1), new Vector2(0, 1), new Vector2(0, 1), new Vector2(px, top), new Vector2(pwid, titleH + stageH));
            var boards = Catalog.BoardsFor(draft.Civ).ToList();
            PickTitle(pick, "Board", 0, "", pwid);
            float wellH = stageH, rowH = 54;
            var well = Win.Well(pick, "Boards");
            well.rectTransform.At(0, frameTop, pwid, wellH, 0, 1);
            float bw = pwid - 16;
            for (int i = 0; i < boards.Count; i++)
            {
                var bd = boards[i];
                bool sel = bd.Id == draft.boardId;
                var p = Win.Plate(well.transform, "Board" + bd.Id, "", sel, () => { draft.boardId = bd.Id; Paint(); });
                p.GetComponent<RectTransform>().At(8, -8 - i * (rowH + 6), bw, rowH, 0, 1);
                var sw = Ui.Image(p.transform, "Swatch", Color.white, Theme.BoardThumb(bd.Id));
                sw.rectTransform.At(26, 0, 30, 30, 0, 0.5f);
                var nm = Ui.Label(p.transform, "Name", bd.Name.ToUpperInvariant() + (bd.Civ == null ? "  ·  SHARED" : ""), Theme.BodyBold, 14, sel ? Win.Ink : Theme.Hex("#e8dfcf"), TextAnchor.MiddleLeft);
                nm.rectTransform.Fill(52, 0, 12, 0);
            }
            float stageBottom = titleH + stageH;

            // halls under the preview: one row of the civilization's own halls, one row of the shared ones
            var all = Catalog.HallsFor(draft.Civ).ToList();
            var groups = new[] { ("Hall", all.Where(h => h.Civ != null).ToList()), ("Shared", all.Where(h => h.Civ == null).ToList()) };
            int cols = Mathf.Max(1, groups.Max(g => g.Item2.Count));
            const float labelW = 92, hh = 78, gap = 8;
            float avail = 1340 - 88 - labelW, hw = Mathf.Min(hh * 16f / 9f, (avail - (cols - 1) * gap) / cols);
            float hy = top - stageBottom - 16;
            for (int g = 0; g < groups.Length; g++)
            {
                float ry = hy - g * (hh + 10);
                var cap = Win.Caption(main, "HallRow" + groups[g].Item1, groups[g].Item1, 44, ry - hh / 2 + 11, labelW - 8);
                for (int i = 0; i < groups[g].Item2.Count; i++)
                {
                    var hd = groups[g].Item2[i];
                    bool sel = hd.Id == draft.hallId;
                    var card = Ui.Image(main, "Hall" + hd.Id, sel ? Win.GoldHi : Theme.Hex("#55432f"), null, true);
                    card.rectTransform.At(44 + labelW + i * (hw + gap), ry, hw, hh, 0, 1);
                    var inner = Ui.Rect("Clip", card.transform).Fill(sel ? 3 : 1, sel ? 3 : 1, sel ? 3 : 1, sel ? 3 : 1);
                    inner.gameObject.AddComponent<RectMask2D>();
                    Ui.Cover(inner, "Img", Theme.Hall(hd.Id, true), Color.white);
                    var b = card.gameObject.AddComponent<Button>();
                    b.targetGraphic = card;
                    b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); draft.hallId = hd.Id; Paint(); });
                    if (sel) Win.Check(card.transform, -4, -4, 20);
                }
            }
        }

        /// <summary>A selectable row (art slot on the left, name, then a check or a lock with its level).</summary>
        RectTransform OptionRow(Transform parent, string name, string label, int unlockLevel, bool selected, float x, float y, float w, UnityEngine.Events.UnityAction pick)
        {
            bool locked = unlockLevel > draft.Level;
            var bg = Ui.Image(parent, name, selected ? Theme.Hex("#5a4220", 0.55f) : Theme.Hex("#1c140f", 0.6f), Theme.Rounded, !locked);
            bg.rectTransform.At(x, y, w, 56, 0, 1);
            var o = bg.gameObject.AddComponent<Outline>();
            o.effectColor = selected ? Win.GoldHi : Win.LineSoft; o.effectDistance = new Vector2(1, -1);
            var l = Ui.Label(bg.transform, "Name", Ui.Spaced(label.ToUpperInvariant(), 1), Theme.Display, 16, locked ? Win.Muted : Win.Ivory, TextAnchor.MiddleLeft);
            l.rectTransform.At(68, 0, w - 160, 30, 0, 0.5f);
            if (locked)
            {
                var lk = Ui.Picture(bg.transform, "Lock", Theme.Icon("lock"));
                lk.color = Win.Muted;
                lk.rectTransform.At(-56, 0, 18, 18, 1, 0.5f);
                var lv = Ui.Label(bg.transform, "Level", $"LV {unlockLevel}", Theme.Display, 12, Win.Muted, TextAnchor.MiddleRight);
                lv.rectTransform.At(-14, 0, 44, 20, 1, 0.5f);
            }
            else
            {
                if (selected) Win.Check(bg.transform, -14, -17, 22);
                var b = bg.gameObject.AddComponent<Button>();
                b.targetGraphic = bg;
                b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); pick(); });
            }
            return bg.rectTransform;
        }

        /// <summary>A small round gold button with a pencil: shows that the portrait and the name can be changed.</summary>
        static void EditBadge(RectTransform parent, string name, float x, float y, float size, UnityEngine.Events.UnityAction onClick)
        {
            var b = Ui.Image(parent, name, Color.white, Theme.Gradient(true, 0, Theme.Hex("#f0d79c"), Theme.Hex("#b0843c"), Theme.Hex("#7a5622")));
            b.sprite = Theme.Circle;
            b.rectTransform.At(x, y, size, size, 0.5f, 1);
            var sh = b.gameObject.AddComponent<Shadow>();
            sh.effectColor = new Color(0, 0, 0, 0.5f); sh.effectDistance = new Vector2(0, -3);
            var ic = Ui.Picture(b.transform, "Icon", Theme.Icon("edit"));
            ic.color = Theme.Hex("#2a1c0a");
            ic.rectTransform.At(0, 0, size * 0.5f, size * 0.5f);
            var btn = b.gameObject.AddComponent<Button>();
            btn.targetGraphic = b;
            btn.onClick.AddListener(() => { Sfx.Play(SoundName.Select); onClick(); });
        }

        /// <summary>The civilization's 4 photos and its emblem, in a framed panel under the portrait; a click outside closes it.</summary>
        void AvatarPicker(RectTransform body)
        {
            var catcher = Ui.Image(body, "AvatarCatcher", new Color(0, 0, 0, 0));
            catcher.rectTransform.Fill();
            var cb = catcher.gameObject.AddComponent<Button>();
            cb.targetGraphic = catcher;
            cb.onClick.AddListener(() => { avatarOpen = false; Paint(); });
            const float W = 310, H = 124;
            var pop = Ui.Image(body, "AvatarPicker", Theme.Hex("#241a14", 0.98f));
            pop.rectTransform.At(IdW / 2 - W / 2, -228, W, H, 0, 1);
            var o1 = pop.gameObject.AddComponent<Outline>();
            o1.effectColor = Theme.Hex("#8a6a3c"); o1.effectDistance = new Vector2(1, -1);
            var sh = pop.gameObject.AddComponent<Shadow>();
            sh.effectColor = new Color(0, 0, 0, 0.6f); sh.effectDistance = new Vector2(0, -12);
            var inner = Ui.Image(pop.transform, "Rule", new Color(0, 0, 0, 0));
            inner.rectTransform.Fill(4, 4, 4, 4);
            var io = inner.gameObject.AddComponent<Outline>();
            io.effectColor = new Color(0.79f, 0.64f, 0.4f, 0.35f); io.effectDistance = new Vector2(1, -1);
            var r = pop.rectTransform;
            PickTitle(r, "Avatar", -12, draft.avatar > 0 ? $"{Two(draft.avatar)} — 04" : "— — 04", W - 32);
            ((RectTransform)r.Find("AvatarTitle")).anchoredPosition += new Vector2(16, 0);
            var aside = r.Find("AvatarAside");
            if (aside != null) ((RectTransform)aside).anchoredPosition += new Vector2(16, 0);
            for (int i = 0; i <= 4; i++)
            {
                int idx = i == 4 ? 0 : i + 1;
                bool sel = draft.avatar == idx;
                var ring = Ui.Image(r, "Avatar" + idx, sel ? Win.GoldHi : Theme.Hex("#55432f"), Theme.Circle, true);
                ring.rectTransform.At(16 + i * 56, -50, 50, 50, 0, 1);
                var face = Ui.Image(ring.transform, "Face", Color.white, Theme.Circle);
                face.rectTransform.Fill(3, 3, 3, 3);
                face.gameObject.AddComponent<Mask>().showMaskGraphic = true;
                var pic = Ui.Picture(face.transform, "Pic", Theme.Avatar(draft.Civ, idx));
                pic.preserveAspect = false;
                pic.rectTransform.Fill();
                var b = ring.gameObject.AddComponent<Button>();
                b.targetGraphic = ring;
                b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); draft.avatar = idx; avatarOpen = false; error = ""; Paint(); });
                if (sel) Win.Check(ring.transform, 2, 2, 18);
            }
        }

        static void PickTitle(RectTransform parent, string title, float y, string aside, float w)
        {
            var t = Ui.Label(parent, title + "Title", Ui.Spaced(title.ToUpperInvariant(), 1), Theme.Display, 22, Win.Ivory, TextAnchor.MiddleLeft);
            t.rectTransform.At(0, y, w, 28, 0, 1);
            if (aside.Length > 0)
            {
                var a = Ui.Label(parent, title + "Aside", aside, Theme.Name, 16, Win.Muted, TextAnchor.MiddleRight);
                a.rectTransform.At(0, y, w, 28, 0, 1);
            }
        }

        void SetCiv(Civ civId)
        {
            if (civId == draft.Civ) return;
            string oldBoard = draft.boardId, oldHall = draft.hallId;
            draft.Civ = civId;
            if (draft.avatar > 0) draft.avatar = 1;   // photos belong to their civilization
            draft.Normalize();
            var parts = new System.Collections.Generic.List<string>();
            if (draft.boardId != oldBoard) parts.Add($"board: {Catalog.Board(draft.boardId).Name}");
            if (draft.hallId != oldHall) parts.Add($"hall: {Catalog.Hall(draft.hallId).Name}");
            if (parts.Count > 0) app.Toast($"{Catalog.Get(civId).Name} has its own items – your {string.Join(", ", parts)}.");
            Paint();
        }

        // ───────────────────────── profile ─────────────────────────

        void ProfileMode(RectTransform main)
        {
            float y = Win.SectionHead(main, "Commander's record", "Your profile", "Progress is saved after every match.", -22);
            const float colW = 420, titleW = 400, cardH = 452;   // both cards: caption at the top, rows below
            // left: name + profile frames (each with a preview of the avatar in that frame)
            var card = Ui.Image(main, "IdentityCard", Theme.Hex("#120d0a", 0.4f));
            card.rectTransform.At(44, y, colW, cardH, 0, 1);
            var co = card.gameObject.AddComponent<Outline>();
            co.effectColor = Win.LineSoft; co.effectDistance = new Vector2(1, -1);
            Win.Caption(card.transform, "FramesLabel", "Profile frame", 24, -24, 300);
            for (int i = 0; i < Catalog.Frames.Length; i++)
            {
                var fd = Catalog.Frames[i];
                var row = OptionRow(card.transform, "Frame" + fd.Id, fd.Name, fd.UnlockLevel, draft.frameId == fd.Id, 24, -52 - i * 64, colW - 48, () => { draft.frameId = fd.Id; Paint(); });
                var ring = Ui.Image(row, "Ring", Color.white, Theme.Circle);
                ring.sprite = Theme.Circle;
                ring.color = Theme.Hex(fd.Hi);
                ring.rectTransform.At(10, 0, 42, 42, 0, 0.5f);
                var inner = Ui.Image(ring.transform, "Lo", Theme.Hex(fd.Lo), Theme.Circle);
                inner.rectTransform.Fill(3, 3, 3, 3);
                var face = Ui.Image(inner.transform, "Face", Color.white, Theme.Circle);
                face.rectTransform.Fill(2, 2, 2, 2);
                face.gameObject.AddComponent<Mask>().showMaskGraphic = true;
                var pic = Ui.Picture(face.transform, "Pic", Theme.Avatar(draft.Civ, draft.avatar));
                pic.preserveAspect = false;
                pic.rectTransform.Fill();
                if (fd.UnlockLevel > draft.Level) ring.color = Color.Lerp(ring.color, Color.black, 0.35f);
            }

            // middle: ranks, top to bottom, each with its insignia
            var ranks = Ui.Image(main, "RankCard", Theme.Hex("#120d0a", 0.4f));
            ranks.rectTransform.At(44 + colW + 20, y, titleW, cardH, 0, 1);
            var ro = ranks.gameObject.AddComponent<Outline>();
            ro.effectColor = Win.LineSoft; ro.effectDistance = new Vector2(1, -1);
            Win.Caption(ranks.transform, "TitleLabel", "Title", 24, -24, 300);
            for (int i = 0; i < Catalog.Titles.Length; i++)
            {
                var ti = Catalog.Titles[i];
                var row = OptionRow(ranks.transform, "Rank" + ti.Id, ti.Name, ti.UnlockLevel, draft.titleId == ti.Id, 24, -52 - i * 64, titleW - 48, () => { draft.titleId = ti.Id; Paint(); });
                var art = Ui.Picture(row, "Insignia", Theme.Art("Ranks/" + ti.Id));
                art.rectTransform.At(8, 0, 46, 46, 0, 0.5f);
                if (ti.UnlockLevel > draft.Level) art.color = Theme.Hex("#7a7068", 0.85f);
            }

            // statistics: 8 tiles + recent matches
            string Rate() => draft.matches == 0 ? "–" : Mathf.RoundToInt(100f * draft.victories / draft.matches) + "%";
            var stats = new (string, string)[] { ("Total matches", draft.matches.ToString()), ("Victories", draft.victories.ToString()), ("Defeats", draft.defeats.ToString()), ("Draws", draft.draws.ToString()), ("Win rate", Rate()), ("Checkmates", draft.checkmates.ToString()), ("Level", draft.Level.ToString()), ("Total XP", draft.xp.ToString()) };
            float sx = 44 + colW + 20 + titleW + 24, sw = (1340 - sx - 44 - 10) / 2f;
            for (int i = 0; i < stats.Length; i++)
            {
                var box = Win.Well(main, "Stat" + i);
                box.rectTransform.At(sx + (i % 2) * (sw + 10), y - (i / 2) * 116, sw, 104, 0, 1);
                var v = Ui.Label(box.transform, "Value", stats[i].Item2, Theme.Display, 34, Win.Ivory, TextAnchor.MiddleLeft);
                v.rectTransform.At(18, 12, sw - 30, 44, 0, 0.5f);
                var l = Ui.Label(box.transform, "Label", Ui.Spaced(stats[i].Item1.ToUpperInvariant(), 1), Theme.BodyBold, 11, Win.Muted, TextAnchor.MiddleLeft);
                l.rectTransform.At(18, -24, sw - 24, 20, 0, 0.5f);
            }
            var recentY = y - cardH - 22;
            Win.Caption(main, "RecentLabel", "Recent matches", 44, recentY, 400);
            var lines = draft.history.Take(6).Select(r => $"{r.date}   <b>{r.outcome.ToUpperInvariant()}</b>   vs {Catalog.Get((Civ)r.opponentCiv).Name}  ·  {(Difficulty)r.difficulty}  ·  {r.moves} moves  ·  +{r.xp} XP");
            var recent = Ui.Label(main, "Recent", draft.history.Count == 0 ? "No matches yet – your first battle awaits." : string.Join("\n", lines), Theme.Name, 19, Win.Text, TextAnchor.UpperLeft);
            recent.rectTransform.At(44, recentY - 30, 1340 - 88, 170, 0, 1);
            if (draft.history.Count == 0)
            {
                var go = Win.Plate(main, "FirstBattle", "Begin your first battle", true, () => app.Show(ScreenId.MatchSetup), 16);
                go.GetComponent<RectTransform>().At(44, recentY - 70, 360, 58, 0, 1);
            }
        }

        // ───────────────────────── behaviour ─────────────────────────

        void Close()
        {
            if (Dirty) app.Confirm("Discard your unsaved changes?", "Discard", () => app.Show(ScreenId.Menu));
            else app.Show(ScreenId.Menu);
        }

        public override bool OnEscape() { Close(); return true; }

        void Save()
        {
            var nm = Profile.CleanName(draft.username);
            if (nm.Length < 2) { error = "Your name needs 2–18 characters."; Paint(); return; }
            draft.username = nm;
            draft.Normalize();
            error = "";
            JsonUtility.FromJsonOverwrite(JsonUtility.ToJson(draft), Store.Profile);
            Store.SaveProfile();
            app.MatchPlayerCiv = Store.Profile.Civ;
            if (app.MatchAiCiv == Store.Profile.Civ) app.MatchAiCiv = Store.Profile.Civ == Civ.Roman ? Civ.Turkish : Civ.Roman;
            app.SetBackground(Store.Profile.hallId, true);
            app.Toast(mode == Mode.Appearance ? "Appearance saved" : "Profile saved");
            Paint();
        }
    }

    public class SettingsScreen : ScreenBase
    {
        public override void Build() => Paint();

        void Paint()
        {
            Ui.Clear(root);
            var s = Store.Settings;
            var f = Win.Build(root, "Game settings", "Sound. Motion. Clarity.", "Settings", () => app.Show(ScreenId.Menu), 1500);
            var body = f.Body;

            // audio column
            float y = Win.SectionHead(body, "", "Audio", "Music, effects and the voice of your army.", -26);
            var colW = 760f;
            Row(body, "Effects volume", "", 44, y, colW);
            var sliderBg = Ui.Image(body, "Slider", Theme.Hex("#120d0a"), Theme.Rounded, true);
            sliderBg.rectTransform.At(44 + colW - 250, y - 22, 240, 8, 0, 1);
            var fillArea = Ui.Rect("Fill Area", sliderBg.transform).Fill();
            var fill = Ui.Image(fillArea, "Fill", Win.GoldHi, Theme.Rounded);
            fill.rectTransform.Fill();
            var handleArea = Ui.Rect("Handle Area", sliderBg.transform).Fill();
            var handle = Ui.Image(handleArea, "Handle", Win.Ivory, Theme.Circle, true);
            handle.rectTransform.sizeDelta = new Vector2(26, 26);
            var slider = sliderBg.gameObject.AddComponent<Slider>();
            slider.fillRect = fill.rectTransform; slider.handleRect = handle.rectTransform; slider.targetGraphic = handle;
            slider.minValue = 0; slider.maxValue = 1; slider.value = s.sfxVolume;
            slider.onValueChanged.AddListener(v => { s.sfxVolume = v; Store.SaveSettings(); });

            y -= 76;
            Row(body, "Piece sounds", "Choose a sound pack – a short preview plays.", 44, y, colW);
            string[] packs = { "Classic Wood", "Marble", "Soft Felt" };
            string[] desc = { "Heavy wooden pieces, a deep round tok", "Weighted stone pieces, a firm clack", "Felt-based pieces, soft and deep" };
            var well = Win.Well(body, "Packs");
            well.rectTransform.At(44, y - 64, colW, 3 * 62 + 14, 0, 1);
            for (int i = 0; i < 3; i++)
            {
                int idx = i;
                bool sel = s.soundPack == i;
                var b = Win.Plate(well.transform, "Pack" + i, "", sel, () => { s.soundPack = idx; Store.SaveSettings(); Sfx.Preview((SoundPack)idx); Paint(); });
                b.GetComponent<RectTransform>().At(8, -7 - i * 62, colW - 16, 58, 0, 1);
                var n = Ui.Label(b.transform, "Name", Ui.Spaced(packs[i].ToUpperInvariant(), 1), Theme.BodyBold, 15, sel ? Win.Ink : Theme.Hex("#e8dfcf"), TextAnchor.MiddleLeft);
                n.rectTransform.At(24, 0, 300, 24, 0, 0.5f);
                var d = Ui.Label(b.transform, "Desc", desc[i], Theme.Name, 17, sel ? Theme.Hex("#4a3214") : Theme.Hex("#bfae92"), TextAnchor.MiddleLeft);
                d.rectTransform.At(300, 0, colW - 380, 24, 0, 0.5f);
                var play = Ui.Label(b.transform, "Play", "▶", Theme.Name, 18, sel ? Win.Ink : Win.GoldHi, TextAnchor.MiddleCenter);
                play.rectTransform.At(-30, 0, 24, 24, 1, 0.5f);
            }
            y -= 64 + 3 * 62 + 14 + 26;
            Toggle(body, "Battle cries", "When you give check, your army calls it in its own language.", 44, y, colW, s.battleCries, v => s.battleCries = v);

            // gameplay column
            float gx = 44 + colW + 60, gw = 1500 - gx - 44;
            var gameplay = Ui.Rect("Gameplay", body);
            gameplay.Place(new Vector2(0, 0), new Vector2(0, 1), new Vector2(0, 0.5f), new Vector2(gx - 44, 0), new Vector2(gw + 88, 0));
            float gy = Win.SectionHead(gameplay, "", "Gameplay", "", -26);
            var note = Ui.Label(gameplay, "Note", "How the board helps you read the game.", Theme.Name, 20, Theme.Hex("#cdbb9c"), TextAnchor.MiddleLeft);
            note.rectTransform.At(44, gy + 14, gw, 28, 0, 1);
            gy -= 40;
            Toggle(gameplay, "Show legal moves", "Highlight the squares a piece can reach.", 44, gy, gw, s.showLegalMoves, v => s.showLegalMoves = v);
            Toggle(gameplay, "Animations", "Moves slide and pieces react.", 44, gy - 96, gw, s.animations, v => s.animations = v);

            Win.Status(f, "Changes are saved instantly", "They apply to every match and every civilization.");
            Win.Actions(f, ("Back", true, () => app.Show(ScreenId.Menu)));
        }

        static void Row(Transform t, string label, string hint, float x, float y, float w)
        {
            var l = Ui.Label(t, "L" + label, Ui.Spaced(label.ToUpperInvariant(), 1), Theme.BodyBold, 17, Win.Ivory, TextAnchor.MiddleLeft);
            l.rectTransform.At(x, y, w - 280, 26, 0, 1);
            if (hint.Length > 0)
            {
                var h = Ui.Label(t, "H" + label, hint, Theme.Name, 18, Win.Muted, TextAnchor.MiddleLeft);
                h.rectTransform.At(x, y - 28, w - 150, 24, 0, 1);
            }
            var rule = Ui.Image(t, "R" + label, Win.LineSoft);
            rule.rectTransform.At(x, y + 14, w, 1, 0, 1);
        }

        void Toggle(Transform t, string label, string hint, float x, float y, float w, bool value, System.Action<bool> set)
        {
            Row(t, label, hint, x, y, w);
            var b = Win.Plate(t, "T" + label, value ? "On" : "Off", value, () => { set(!value); Store.SaveSettings(); Paint(); }, 15);
            b.GetComponent<RectTransform>().At(x + w - 120, y - 2, 120, 50, 0, 1);
        }
    }
}
