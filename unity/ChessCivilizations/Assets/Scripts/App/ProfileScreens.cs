// Profile (identity, civilization, avatar, board, hall, statistics) and Settings.
// Changes are made on a draft and stored with Save; a civilization's own boards and halls
// are only offered while playing it (same rule as the web game).
using System.Linq;
using ChessCiv.Core;
using UnityEngine;

namespace ChessCiv.App
{
    public class ProfileScreen : ScreenBase
    {
        enum Tab { Overview, Civilization, Avatar, Board, Hall }
        Tab tab;
        /// <summary>Set before showing the profile to open it on the Civilization tab (the menu's "Change").</summary>
        public static bool OpenOnCivilization;
        Profile draft;
        string notice = "";

        public override void Build()
        {
            draft = JsonUtility.FromJson<Profile>(JsonUtility.ToJson(Store.Profile));
            if (OpenOnCivilization) tab = Tab.Civilization;
            OpenOnCivilization = false;
            Paint();
        }

        bool Dirty => JsonUtility.ToJson(draft) != JsonUtility.ToJson(Store.Profile);

        void Paint()
        {
            Ui.Clear(root);
            var shade = Ui.Image(root, "Shade", new Color(0.05f, 0.05f, 0.07f, 0.55f));
            shade.rectTransform.Fill();

            // identity column
            var id = Ui.Panel(root, "Identity");
            id.rectTransform.At(80, 0, 400, 860, 0, 0.5f);
            var av = Ui.Picture(id.transform, "Avatar", Theme.Avatar(draft.Civ, draft.avatar));
            av.rectTransform.At(0, -50, 200, 200, 0.5f, 1);
            var nm = Ui.Label(id.transform, "Name", draft.username, Theme.Name, 38, Theme.White, TextAnchor.MiddleCenter, FontStyle.Bold);
            nm.rectTransform.At(0, -290, 360, 50, 0.5f, 1);
            var title = Progression.TitleFor(draft.Level);
            var rank = Ui.Label(id.transform, "Rank", $"{title.Name.ToUpperInvariant()} · LEVEL {draft.Level}", Theme.BodyBold, 18, Theme.Gold, TextAnchor.MiddleCenter);
            rank.rectTransform.At(0, -336, 360, 26, 0.5f, 1);
            int start = Progression.XpForLevel(draft.Level), end = Progression.XpForLevel(draft.Level + 1);
            var bar = Ui.Image(id.transform, "XpBar", Theme.Hex("#24262b"), Theme.Rounded);
            bar.rectTransform.At(0, -380, 320, 10, 0.5f, 1);
            var fill = Ui.Image(bar.transform, "Fill", Theme.Gold, Theme.Rounded).rectTransform;
            fill.Place(Vector2.zero, new Vector2(Mathf.Clamp01((draft.xp - start) / (float)Mathf.Max(1, end - start)), 1), new Vector2(0, 0.5f), Vector2.zero, Vector2.zero);
            var xp = Ui.Label(id.transform, "Xp", $"{draft.xp - start} / {end - start} XP", Theme.Body, 16, Theme.TextDim, TextAnchor.MiddleCenter);
            xp.rectTransform.At(0, -404, 320, 24, 0.5f, 1);
            var civ = Ui.Picture(id.transform, "Banner", Theme.Banner(draft.Civ));
            civ.rectTransform.At(0, -450, 140, 224, 0.5f, 1);
            var reset = Ui.Button(id.transform, "Reset", "Reset profile", Ui.ButtonKind.Quiet, () => app.Confirm("Delete this profile and start again?", "Reset", () => { Store.ResetProfile(); app.Show(ScreenId.Onboarding); }), 17);
            reset.GetComponent<RectTransform>().At(0, 24, 220, 40, 0.5f, 0);

            // tabs
            var tabs = new[] { Tab.Overview, Tab.Civilization, Tab.Avatar, Tab.Board, Tab.Hall };
            for (int i = 0; i < tabs.Length; i++)
            {
                var t = tabs[i];
                var b = Ui.Button(root, "Tab" + t, t.ToString(), t == tab ? Ui.ButtonKind.Primary : Ui.ButtonKind.Ghost, () => { tab = t; Paint(); }, 19);
                b.GetComponent<RectTransform>().At(520 + i * 200, -90, 190, 54, 0, 1);
            }
            var content = Ui.Panel(root, "Content").rectTransform;
            content.Place(new Vector2(0, 0), new Vector2(1, 1), new Vector2(0, 0), new Vector2(520, 140), new Vector2(-600, -300));
            switch (tab)
            {
                case Tab.Overview: Overview(content); break;
                case Tab.Civilization: Civilizations(content); break;
                case Tab.Avatar: Avatars(content); break;
                case Tab.Board: Boards(content); break;
                case Tab.Hall: Halls(content); break;
            }

            if (notice.Length > 0)
            {
                var n = Ui.Label(root, "Notice", notice, Theme.Body, 18, Theme.Hex("#dfe8ff"), TextAnchor.MiddleLeft);
                n.rectTransform.At(520, 104, 1000, 26, 0, 0);
            }
            var dirty = Ui.Label(root, "Dirty", Dirty ? "Unsaved changes" : "", Theme.BodyBold, 17, Theme.Gold, TextAnchor.MiddleRight);
            dirty.rectTransform.At(-560, 62, 300, 30, 1, 0);
            var cancel = Ui.Button(root, "Close", Dirty ? "Cancel" : "Back", Ui.ButtonKind.Ghost, Close, 20);
            cancel.GetComponent<RectTransform>().At(-330, 40, 200, 60, 1, 0);
            var save = Ui.Button(root, "Save", "Save profile", Ui.ButtonKind.Primary, Save, 22);
            save.GetComponent<RectTransform>().At(-80, 40, 240, 64, 1, 0);
            save.interactable = Dirty;
        }

        void Close()
        {
            if (Dirty) app.Confirm("Discard your unsaved changes?", "Discard", () => app.Show(ScreenId.Menu));
            else app.Show(ScreenId.Menu);
        }

        public override bool OnEscape() { Close(); return true; }

        void Save()
        {
            var nm = Profile.CleanName(draft.username);
            if (nm.Length < 2) { notice = "Your name needs 2–18 characters."; Paint(); return; }
            draft.username = nm;
            JsonUtility.FromJsonOverwrite(JsonUtility.ToJson(draft), Store.Profile);
            Store.SaveProfile();
            app.MatchPlayerCiv = Store.Profile.Civ;
            if (app.MatchAiCiv == Store.Profile.Civ) app.MatchAiCiv = Store.Profile.Civ == Civ.Roman ? Civ.Turkish : Civ.Roman;
            app.SetBackground(Store.Profile.hallId, true);
            notice = "";
            app.Toast("Profile saved");
            Paint();
        }

        void Overview(RectTransform c)
        {
            var nameLbl = Ui.Label(c, "NameLabel", "Name", Theme.BodyBold, 18, Theme.TextDim, TextAnchor.MiddleLeft);
            nameLbl.rectTransform.At(40, -40, 300, 26, 0, 1);
            var field = Ui.Panel(c, "NameField", Theme.Hex("#121418", 0.95f));
            field.rectTransform.At(40, -76, 520, 60, 0, 1);
            var text = Ui.Label(field.transform, "Text", "", Theme.Name, 28, Theme.White, TextAnchor.MiddleLeft, FontStyle.Bold);
            text.rectTransform.Fill(16, 0, 16, 0); text.supportRichText = false;
            var input = field.gameObject.AddComponent<UnityEngine.UI.InputField>();
            input.textComponent = text; input.characterLimit = 18; input.text = draft.username;
            input.onEndEdit.AddListener(v => { draft.username = v; Paint(); });

            string Rate() => draft.matches == 0 ? "–" : Mathf.RoundToInt(100f * draft.victories / draft.matches) + "%";
            var stats = new (string, string)[] { ("Matches", draft.matches.ToString()), ("Victories", draft.victories.ToString()), ("Defeats", draft.defeats.ToString()), ("Draws", draft.draws.ToString()), ("Win rate", Rate()), ("Checkmates", draft.checkmates.ToString()), ("Total XP", draft.xp.ToString()), ("Level", draft.Level.ToString()) };
            for (int i = 0; i < stats.Length; i++)
            {
                var box = Ui.Panel(c, "Stat" + i, Theme.PanelSoft);
                box.rectTransform.At(40 + (i % 4) * 280, -180 - (i / 4) * 130, 260, 112, 0, 1);
                var v = Ui.Label(box.transform, "Value", stats[i].Item2, Theme.Display, 40, Theme.White, TextAnchor.MiddleLeft, FontStyle.Bold);
                v.rectTransform.At(20, 10, 220, 50, 0, 0.5f);
                var l = Ui.Label(box.transform, "Label", stats[i].Item1.ToUpperInvariant(), Theme.BodyBold, 15, Theme.TextDim, TextAnchor.MiddleLeft);
                l.rectTransform.At(20, -28, 220, 24, 0, 0.5f);
            }
            var recentLbl = Ui.Label(c, "RecentLabel", "RECENT MATCHES", Theme.BodyBold, 16, Theme.TextDim, TextAnchor.MiddleLeft);
            recentLbl.rectTransform.At(40, -460, 400, 24, 0, 1);
            var lines = draft.history.Take(6).Select(r => $"{r.date}   {r.outcome.ToUpperInvariant(),-8}  vs {Catalog.Get((Civ)r.opponentCiv).Name}  ·  {(Difficulty)r.difficulty}  ·  {r.moves} moves  ·  +{r.xp} XP");
            var recent = Ui.Label(c, "Recent", draft.history.Count == 0 ? "No matches yet." : string.Join("\n", lines), Theme.Body, 19, Theme.Text, TextAnchor.UpperLeft);
            recent.rectTransform.At(40, -494, 1100, 200, 0, 1);
        }

        void Civilizations(RectTransform c)
        {
            for (int i = 0; i < 4; i++)
            {
                var def = Catalog.Civs[i];
                var civId = def.Id;
                var card = Ui.Card(c, "Civ" + def.Key, Theme.Banner(civId), def.Name, def.Tag, civId == draft.Civ, () => SetCiv(civId));
                card.GetComponent<RectTransform>().At(40 + i * 280, -30, 260, 360, 0, 1);
            }
            var lbl = Ui.Label(c, "SetLabel", $"THE {Catalog.Get(draft.Civ).Name.ToUpperInvariant()} SET", Theme.BodyBold, 16, Theme.TextDim, TextAnchor.MiddleLeft);
            lbl.rectTransform.At(40, -420, 500, 24, 0, 1);
            var types = new[] { PieceType.King, PieceType.Queen, PieceType.Bishop, PieceType.Knight, PieceType.Rook, PieceType.Pawn };
            for (int i = 0; i < 6; i++)
            {
                for (int s = 0; s < 2; s++)
                {
                    var side = s == 0 ? Side.White : Side.Black;
                    var pic = Ui.Picture(c, $"P{i}{s}", Theme.Piece(draft.Civ, side, types[i]));
                    pic.rectTransform.At(40 + i * 186 + s * 84, -456, 90, 140, 0, 1);
                }
                var role = Ui.Label(c, "Role" + i, $"{Catalog.RoleTitles[i]}\n<color=#a7a9ad>{Catalog.Get(draft.Civ).Characters[i]}</color>", Theme.Body, 16, Theme.Text, TextAnchor.UpperCenter);
                role.rectTransform.At(40 + i * 186, -600, 170, 50, 0, 1);
            }
        }

        void SetCiv(Civ civId)
        {
            if (civId == draft.Civ) return;
            string oldBoard = draft.boardId, oldHall = draft.hallId;
            draft.Civ = civId;
            draft.Normalize();
            var parts = new System.Collections.Generic.List<string>();
            if (draft.boardId != oldBoard) parts.Add($"board: {Catalog.Board(draft.boardId).Name}");
            if (draft.hallId != oldHall) parts.Add($"hall: {Catalog.Hall(draft.hallId).Name}");
            notice = parts.Count > 0 ? $"{Catalog.Get(civId).Name} has its own items – your {string.Join(", ", parts)}." : "";
            Paint();
        }

        void Avatars(RectTransform c)
        {
            var def = Catalog.Get(draft.Civ);
            for (int i = 0; i <= 4; i++)
            {
                int idx = i == 4 ? 0 : i + 1;
                var card = Ui.Card(c, "Avatar" + idx, Theme.Avatar(draft.Civ, idx), idx == 0 ? "Civilization emblem" : def.AvatarNames[idx - 1], null, draft.avatar == idx, () => { draft.avatar = idx; Paint(); });
                card.GetComponent<RectTransform>().At(40 + i * 230, -30, 210, 260, 0, 1);
            }
        }

        void Boards(RectTransform c)
        {
            var list = Catalog.BoardsFor(draft.Civ).ToList();
            var lbl = Ui.Label(c, "Label", $"Boards of {Catalog.Get(draft.Civ).Name}, then the shared board. Other civilizations' boards open when you play them.", Theme.Body, 18, Theme.TextDim, TextAnchor.MiddleLeft);
            lbl.rectTransform.At(40, -30, 1100, 26, 0, 1);
            for (int i = 0; i < list.Count; i++)
            {
                var b = list[i];
                var card = Ui.Card(c, "Board" + b.Id, Theme.BoardThumb(b.Id), b.Name, b.Description, draft.boardId == b.Id, () => { draft.boardId = b.Id; Paint(); });
                card.GetComponent<RectTransform>().At(40 + i * 300, -76, 280, 360, 0, 1);
            }
        }

        void Halls(RectTransform c)
        {
            var list = Catalog.HallsFor(draft.Civ).ToList();
            var lbl = Ui.Label(c, "Label", $"Halls of {Catalog.Get(draft.Civ).Name} first, then the shared halls.", Theme.Body, 18, Theme.TextDim, TextAnchor.MiddleLeft);
            lbl.rectTransform.At(40, -30, 1100, 26, 0, 1);
            for (int i = 0; i < list.Count; i++)
            {
                var h = list[i];
                var card = Ui.Card(c, "Hall" + h.Id, Theme.Hall(h.Id), h.Name, null, draft.hallId == h.Id, () => { draft.hallId = h.Id; Paint(); }, true);
                card.GetComponent<RectTransform>().At(40 + (i % 4) * 280, -76 - (i / 4) * 210, 266, 196, 0, 1);
            }
        }
    }

    public class SettingsScreen : ScreenBase
    {
        public override void Build() => Paint();

        void Paint()
        {
            Ui.Clear(root);
            var s = Store.Settings;
            var shade = Ui.Image(root, "Shade", new Color(0.05f, 0.05f, 0.07f, 0.55f));
            shade.rectTransform.Fill();
            var title = Ui.Label(root, "Title", "SETTINGS", Theme.Display, 52, Theme.White, TextAnchor.MiddleCenter, FontStyle.Bold);
            title.rectTransform.At(0, -70, 800, 70, 0.5f, 1);
            var panel = Ui.Panel(root, "Panel");
            panel.rectTransform.At(0, 10, 900, 640);
            var t = panel.transform;

            Row(t, "Effects volume", "", 0);
            var sliderBg = Ui.Image(t, "Slider", Theme.Hex("#2a2e34"), Theme.Rounded, true);
            sliderBg.rectTransform.At(-40, -40, 300, 12, 1, 1);
            var fillArea = Ui.Rect("Fill Area", sliderBg.transform).Fill();
            var fill = Ui.Image(fillArea, "Fill", Theme.Gold, Theme.Rounded);
            fill.rectTransform.Fill();
            var handleArea = Ui.Rect("Handle Area", sliderBg.transform).Fill();
            var handle = Ui.Image(handleArea, "Handle", Theme.White, Theme.Circle, true);
            handle.rectTransform.sizeDelta = new Vector2(28, 28);
            var slider = sliderBg.gameObject.AddComponent<UnityEngine.UI.Slider>();
            slider.fillRect = fill.rectTransform; slider.handleRect = handle.rectTransform; slider.targetGraphic = handle;
            slider.minValue = 0; slider.maxValue = 1; slider.value = s.sfxVolume;
            slider.onValueChanged.AddListener(v => { s.sfxVolume = v; Store.SaveSettings(); });

            Row(t, "Piece sounds", "Choose a sound pack – a short preview plays.", 1);
            string[] packs = { "Classic Wood", "Marble", "Soft Felt" };
            for (int i = 0; i < 3; i++)
            {
                int idx = i;
                var b = Ui.Button(t, "Pack" + i, packs[i], s.soundPack == i ? Ui.ButtonKind.Primary : Ui.ButtonKind.Ghost, () => { s.soundPack = idx; Store.SaveSettings(); Sfx.Preview((SoundPack)idx); Paint(); }, 18);
                b.GetComponent<RectTransform>().At(40 + i * 280, -230, 260, 52, 0, 1);
            }
            Toggle(t, "Show legal moves", "Highlight the squares a piece can reach.", 3, s.showLegalMoves, v => s.showLegalMoves = v);
            Toggle(t, "Battle cries", "When you give check, your army calls it in its own language (caption).", 4, s.battleCries, v => s.battleCries = v);
            Toggle(t, "Animations", "Moves slide and pieces react.", 5, s.animations, v => s.animations = v);

            var back = Ui.Button(root, "Back", "Back", Ui.ButtonKind.Secondary, () => app.Show(ScreenId.Menu), 22);
            back.GetComponent<RectTransform>().At(0, 60, 240, 60, 0.5f, 0);
        }

        static void Row(Transform t, string label, string hint, int i)
        {
            float y = -30 - i * 100;
            var l = Ui.Label(t, "L" + i, label, Theme.BodyBold, 24, Theme.White, TextAnchor.MiddleLeft);
            l.rectTransform.At(40, y, 500, 32, 0, 1);
            if (hint.Length > 0)
            {
                var h = Ui.Label(t, "H" + i, hint, Theme.Body, 17, Theme.TextDim, TextAnchor.MiddleLeft);
                h.rectTransform.At(40, y - 32, 760, 24, 0, 1);
            }
        }

        void Toggle(Transform t, string label, string hint, int i, bool value, System.Action<bool> set)
        {
            Row(t, label, hint, i);
            var b = Ui.Button(t, "T" + i, value ? "On" : "Off", value ? Ui.ButtonKind.Primary : Ui.ButtonKind.Ghost, () => { set(!value); Store.SaveSettings(); Paint(); }, 18);
            b.GetComponent<RectTransform>().At(-40, -30 - i * 100, 120, 48, 1, 1);
        }
    }
}
