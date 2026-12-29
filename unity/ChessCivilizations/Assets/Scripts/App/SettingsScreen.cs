// Settings, the same trays on a phone and on a desktop (the web's SettingsView.ts): sound, play, language and layout, then the small
// links. The bar at the top names the screen, so there is no second heading. A phone shows it all without scrolling: the rows take the
// height there is and the explanations stay away; a desktop has them under each label. Every change is saved at once.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public class SettingsScreen : ScreenBase
    {
        public override void Build()
        {
            Social.Changed += OnSocial;
            hidden = Social.Hidden; friends = Social.State;
            Paint();
            Social.Refresh();
        }

        public override void Leave() => Social.Changed -= OnSocial;

        bool hidden;
        Social.Load friends;
        /// <summary>The friends switch follows the server; nothing else here is worth a repaint.</summary>
        void OnSocial()
        {
            if (root == null || hidden == Social.Hidden && friends == Social.State) return;
            hidden = Social.Hidden; friends = Social.State;
            Paint();
        }

        void HideStatus(bool hide)
        {
            hidden = hide;   // the switch already shows it: no repaint
            Social.SetStatus(app, hide ? FriendState.Offline : FriendState.Online);
        }

        static readonly string[] Packs = { "Classic Wood", "Marble", "Soft Felt" };

        struct Flip { public string Icon, Label, Hint; public bool On; public System.Action<bool> Set; }

        List<Flip> SoundFlips()
        {
            var s = Store.Settings;
            var list = new List<Flip> { new Flip { Icon = "swords", Label = "Battle cries", Hint = "Each army calls \"Check!\" in its own language", On = s.battleCries, Set = v => s.battleCries = v } };
            if (Net.Supported) list.Add(new Flip { Icon = "chat", Label = "Opponent messages", Hint = "Show the quick messages your online opponent sends", On = s.opponentPhrases, Set = v => s.opponentPhrases = v });
            return list;
        }

        List<Flip> PlayFlips()
        {
            var s = Store.Settings;
            var list = new List<Flip>
            {
                new Flip { Icon = "eye", Label = "Show legal moves", Hint = "Highlight the squares a piece can reach.", On = s.showLegalMoves, Set = v => s.showLegalMoves = v },
                new Flip { Icon = "sparkle", Label = "Animations", Hint = "Moves slide and pieces react.", On = s.animations, Set = v => s.animations = v },
                new Flip { Icon = "play", Label = "Opening film", Hint = "The intro film plays when the game starts (once per launch)", On = s.introVideo, Set = v => s.introVideo = v },
            };
            if (Social.State == Social.Load.Ready)
                list.Add(new Flip { Icon = "users", Label = "Hide my online status", Hint = "Your friends see you as offline and cannot watch or invite you", On = Social.Hidden, Set = HideStatus });
            return list;
        }

        void Paint()
        {
            Ui.Clear(root);
            void Back() => app.Show(ScreenId.Menu);
            var sound = SoundFlips(); var play = PlayFlips();
            var f = Win.Build(root, "", "", "", Back, 1360, tagline: null, headH: 0, barTitle: Lang.T("Game settings"), slim: Compact);
            if (Compact)
            {
                const float pad = 18, w = Boot.PortraitW - 2 * pad, gap = 8, edge = 9, packsH = 112, titleH = 42, linksH = 50, note = 30;
                // every row but the fixed parts shares what is left of the screen
                int rows = 4 + sound.Count + play.Count + 2;
                float fixedH = packsH + titleH + note + linksH + 3 * 2 * edge + 3 * gap + 2 * 10;
                float r = Mathf.Clamp((Win.BodyHeight(f) - fixedH) / rows, 46, 64);
                var c = Win.BodyScroll(f, out _);
                float y = -10;
                y = Sound(c, pad, y, w, 2 * edge + packsH + r * (4 + sound.Count), edge, r, packsH, sound) - gap;
                y = Play(c, pad, y, w, 2 * edge + titleH + r * play.Count, edge, titleH, r, play) - gap;
                y = Words(c, pad, y, w, 2 * edge + 2 * r + note, edge, r, note) - gap;
                Links(c, pad, y, w, linksH);
                Win.EndScroll(c, y - linksH, 10);
            }
            else
            {
                const float pad = 24, gap = 14, edge = 14, r = 78, slim = 62, packsH = 134, titleH = 48, linksH = 50;
                float w = (1360 - 2 * pad - gap) / 2, left = 2 * edge + titleH + 2 * slim + 112 + packsH + r * sound.Count, right = 2 * edge + titleH + r * play.Count;
                float langH = Mathf.Max(2 * edge + 76 + 104, left - right - gap), h = Mathf.Max(left, right + gap + langH);
                f.Window.Place(new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0, -34), new Vector2(1360, h + 2 * 22 + gap + linksH + Win.FootH));
                Sound(f.Body, pad, -22, w, h, edge, r, packsH, sound);
                Play(f.Body, pad + w + gap, -22, w, right, edge, titleH, r, play);
                Words(f.Body, pad + w + gap, -22 - right - gap, w, h - right - gap, edge, 76, 0);
                Links(f.Body, pad, -22 - h - gap, 1360 - 2 * pad, linksH);
                Win.Status(f, Lang.T("Changes are saved instantly"), Lang.T("They apply to every match and every civilization."));
            }
            Win.Actions(f, (Lang.T("Back"), true, Back));
        }

        // ───────── the trays ─────────
        /// <summary>From a groove's edge to the plates in it.</summary>
        float In => Compact ? 3 : 6;

        float Sound(Transform t, float x, float y, float w, float h, float edge, float r, float packsH, List<Flip> flips)
        {
            var s = Store.Settings;
            var p = Win.Panel(t, "Audio", x, y, w, h);
            float pad = Compact ? 18 : 24, iw = w - 2 * pad, titleH = Compact ? r : 48, thin = Compact ? r : 62, trackH = Compact ? r : 112;
            float py = -edge;
            // the caption's own switch turns every sound off, like the speaker plate on the main menu
            Win.PanelTitle(p, Lang.T("Audio"), pad, py - (titleH - 30) / 2, iw - 90, Compact ? L.Min : 17);
            var all = Hit(p, "TSound", pad, py, iw, titleH);
            Win.Switch(all, 34, s.soundOn, () => { s.soundOn = !s.soundOn; Music.Refresh(); Store.SaveSettings(); Paint(); });
            py -= titleH;
            Volume(p, "sound", Lang.T("Effects volume"), pad, py, iw, thin, s.sfxVolume, v => s.sfxVolume = v); py -= thin;
            Volume(p, "music", Lang.T("Music volume"), pad, py, iw, thin, s.musicVolume, v => { s.musicVolume = v; Music.Refresh(); }); py -= thin;

            float tw = Compact ? 330 : 350, th = Compact ? Mathf.Min(r - 6, 56) : 52;
            Label(p, "line", "music", Lang.T("Background music"), "", pad, py, iw, thin, tw);
            TrackPicker(p, pad + iw - tw, py - (thin - th) / 2, tw, th, Compact ? 16 : 15);
            if (!Compact) Win.Words(p, "MusicHint", MusicHint, 16, Theme.Hex("#bda88a"), pad + 42, py - thin + 2, iw - 42, 46, TextAnchor.UpperLeft, Theme.Name);
            py -= trackH;

            // piece sounds: three plates side by side in a groove, each plays a short sample
            float headH = Compact ? 42 : 58, plateH = packsH - headH - (Compact ? 4 : 10) - 2 * In, pw = (iw - 2 * In - 12) / 3;
            Label(p, "", "pawn", Lang.T("Piece sounds"), Compact ? "" : Lang.T("Choose a sound pack – a short preview plays."), pad, py, iw, headH, 0);
            var packs = Win.Groove(p, "Packs", pad, py - headH, iw, plateH + 2 * In);
            for (int i = 0; i < 3; i++)
            {
                int idx = i;
                bool sel = s.soundPack == i;
                var b = Win.Plate(packs, "Pack" + i, "", sel, () => { s.soundPack = idx; Store.SaveSettings(); Sfx.Warm(); Sfx.Preview((SoundPack)idx); Paint(); });
                b.GetComponent<RectTransform>().At(In + i * (pw + 6), -In, pw, plateH, 0, 1);
                if (sel) Win.PressIn(b);
                var ink = sel ? Win.Ink : Theme.Hex("#e8dfcf");
                var name = Ui.Label(b.transform, "Name", Lang.T(Packs[i]), Theme.BodyBold, Compact ? L.Min : 17, ink, TextAnchor.MiddleCenter);
                float ic = 14, room = pw - 40, nw = Mathf.Min(name.preferredWidth + 2, room - ic - 6), at = -(nw + ic + 6) / 2;
                name.rectTransform.At(at + ic + 6 + nw / 2, 0, nw, 30);
                var tri = Ui.Picture(b.transform, "Play", Theme.Icon("play"));
                tri.color = ink;
                tri.rectTransform.At(at + ic / 2, 0, ic, ic);
            }
            py -= packsH;
            Flips(p, flips, pad, py, iw, r);
            return y - h;
        }

        float Play(Transform t, float x, float y, float w, float h, float edge, float titleH, float r, List<Flip> flips)
        {
            var p = Win.Panel(t, "Gameplay", x, y, w, h);
            float pad = Compact ? 18 : 24;
            Win.PanelTitle(p, Lang.T("Gameplay"), pad, -edge - (titleH - 30) / 2, w - 2 * pad, Compact ? L.Min : 17);
            Flips(p, flips, pad, -edge - titleH, w - 2 * pad, r, false);
            return y - h;
        }

        /// <summary>The language and the phone layout: plates in a groove beside their labels.</summary>
        float Words(Transform t, float x, float y, float w, float h, float edge, float r, float note)
        {
            var s = Store.Settings;
            var p = Win.Panel(t, "Interface", x, y, w, h);
            float pad = Compact ? 18 : 24, iw = w - 2 * pad, plate = (Compact ? Mathf.Min(r - 4, 60) : 60) - 2 * In, gap = 6, py = -edge;
            void Plates(string id, string[] labels, int active, float pw, System.Action<int> pick)
            {
                float gw = labels.Length * (pw + gap) - gap + 2 * In, gh = plate + 2 * In;
                var groove = Win.Groove(p, id + "s", pad + iw - gw, py - (r - gh) / 2, gw, gh);
                for (int i = 0; i < labels.Length; i++)
                {
                    int idx = i;
                    var b = Win.Plate(groove, id + i, "", i == active, () => pick(idx), Compact ? L.Min : 16);
                    b.transform.Find("Label").GetComponent<Text>().text = labels[i];
                    b.transform.Find("Label").GetComponent<RectTransform>().offsetMin = new Vector2(4, 0);
                    b.transform.Find("Label").GetComponent<RectTransform>().offsetMax = new Vector2(-4, 0);
                    b.GetComponent<RectTransform>().At(In + i * (pw + gap), -In, pw, plate, 0, 1);
                    if (plate < 46) b.GetComponent<Image>().pixelsPerUnitMultiplier = 1.8f;   // a thinner edge where the row is low
                    if (i == active) Win.PressIn(b);
                }
            }
            string[] codes = { "en", "tr" };
            float lw = Compact ? 132 : 124, fw = Compact ? 100 : 100;
            Label(p, "", "globe", Lang.T("Language"), Compact ? "" : Lang.T("Interface language"), pad, py, iw, r, 2 * (lw + gap) + 2 * In);
            Plates("Lang", new[] { "English", "Türkçe" }, Lang.Code == "tr" ? 1 : 0, lw, i => { s.language = codes[i]; Lang.Set(codes[i]); Store.SaveSettings(); Paint(); });
            py -= r;
            // phone layout: automatic on small screens; can be forced (e.g. to check it on a desktop)
            Label(p, "line", "board", Lang.T("Phone layout"), Compact ? "" : Lang.T("Larger board, text and buttons for small screens."), pad, py, iw, r, 3 * (fw + gap) + 2 * In);
            Plates("Phone", new[] { Lang.T("Auto"), Lang.T("On"), Lang.T("Off") }, s.phoneLayout, fw, i => { s.phoneLayout = i; Store.SaveSettings(); app.Relayout(); });
            if (note > 0)
            {
                // what "Off" does on a phone, so the change of form is no surprise
                var n = Ui.Label(p, "PhoneOffNote", Lang.T("Off: the phone turns sideways and shows the desktop layout, scaled down."), Theme.Name, 16, Win.Muted, TextAnchor.MiddleLeft);
                n.rectTransform.At(pad, py - r - 2, iw, 26, 0, 1);
            }
            return y - h;
        }

        void Links(Transform t, float x, float y, float w, float h)
        {
            var items = new (string, string, LegalPage)[] { ("Privacy", "shield", LegalPage.Privacy), ("Support", "chat", LegalPage.Support), ("Terms", "book", LegalPage.Terms) };
            float gap = 8, lw = (w - 2 * gap) / 3;
            for (int i = 0; i < 3; i++)
            {
                var (label, icon, page) = items[i];
                var b = Win.Card(t, "Link" + label, x + i * (lw + gap), y, lw, h, false, () => app.OpenLegal(page));
                var l = Ui.Label(b.transform, "Label", Lang.T(label), Theme.BodyBold, Compact ? L.Min : 17, Win.Sand, TextAnchor.MiddleCenter);
                float ic = 18, tw = Mathf.Min(l.preferredWidth + 2, lw - ic - 24), at = -(tw + ic + 9) / 2;
                l.rectTransform.At(at + ic + 9 + tw / 2, 0, tw, 30);
                var pic = Ui.Picture(b.transform, "Icon", Theme.Icon(icon));
                pic.color = Theme.Hex("#d9ad5e");
                pic.rectTransform.At(at + ic / 2, 0, ic, ic);
            }
        }

        // ───────── rows ─────────

        static RectTransform Hit(Transform p, string name, float x, float y, float w, float h)
        {
            var hit = Ui.Image(p, name, new Color(0, 0, 0, 0.001f), null, true);
            hit.rectTransform.At(x, y, w, h, 0, 1);
            return hit.rectTransform;
        }

        /// <summary>A row's icon, label and (on a desktop) explanation, left of a control <paramref name="controlW"/> wide. A row after
        /// another one starts with a hairline: give <paramref name="line"/> any text for it.</summary>
        void Label(Transform p, string line, string icon, string label, string hint, float x, float y, float w, float h, float controlW)
        {
            if (line.Length > 0) Ui.Image(p, "Line" + label, Theme.Hex("#c99a4e", 0.17f)).rectTransform.At(x, y, w, 1, 0, 1);
            var ic = Ui.Picture(p, "Icon" + label, Theme.Icon(icon));
            ic.color = Theme.Hex("#d9ad5e");
            float isz = 26, tx = x + isz + 16, tw = w - isz - 16 - (controlW > 0 ? controlW + 12 : 0);
            ic.rectTransform.At(x, y - (h - isz) / 2, isz, isz, 0, 1);
            var l = Ui.Label(p, "L" + label, label, Theme.BodyBold, Compact ? 22 : 20, Win.Ivory, TextAnchor.MiddleLeft);
            if (hint.Length == 0) { l.rectTransform.At(tx, y - (h - 34) / 2, tw, 34, 0, 1); return; }
            var n = Ui.Label(p, "H" + label, hint, Theme.Name, 16, Theme.Hex("#bda88a"), TextAnchor.UpperLeft);
            bool two = n.preferredWidth > tw;
            n.lineSpacing = 0.8f;
            float block = 28 + (two ? 42 : 24), top = y - (h - block) / 2;
            l.rectTransform.At(tx, top, tw, 30, 0, 1);
            n.rectTransform.At(tx, top - 28, tw, two ? 48 : 24, 0, 1);
        }

        void Flips(Transform p, List<Flip> flips, float x, float y, float w, float r, bool lineFirst = true)
        {
            for (int i = 0; i < flips.Count; i++)
            {
                var it = flips[i];
                string label = Lang.T(it.Label);
                Label(p, i > 0 || lineFirst ? "line" : "", it.Icon, label, Compact ? "" : Lang.T(it.Hint), x, y - i * r, w, r, 78);
                Win.Switch(Hit(p, "T" + it.Label, x, y - i * r, w, r), 34, it.On, () => { it.Set(!it.On); Store.SaveSettings(); Paint(); });
            }
        }

        void Volume(Transform p, string icon, string label, float x, float y, float w, float h, float value, System.Action<float> set)
        {
            float sw = Compact ? 210 : 260, vw = 48;
            Label(p, "line", icon, label, "", x, y, w, h, sw + vw + 14);
            var v = Ui.Label(p, "V" + label, Mathf.RoundToInt(value * 100).ToString(), Theme.BodyBold, Compact ? 20 : 19, Theme.Hex("#f0d08a"), TextAnchor.MiddleRight);
            v.rectTransform.At(x + w - vw, y - (h - 30) / 2, vw, 30, 0, 1);
            VolumeSlider(p, label, x + w - vw - 14 - sw, y - h / 2 + 6, sw, 12, value, n => { set(n); v.text = Mathf.RoundToInt(n * 100).ToString(); });
        }

        /// <summary>A gold-filled groove with a flat block for a handle; every move is saved.</summary>
        static Slider VolumeSlider(Transform t, string name, float x, float y, float w, float h, float value, System.Action<float> set)
        {
            var bg = Ui.Rect("Slider" + name, t).At(x, y, w, h, 0, 1);
            Ui.Image(bg, "Reach", new Color(0, 0, 0, 0.001f), null, true).rectTransform.Fill(-10, -18, -10, -18);   // easier to hit than the thin groove
            Win.Cut(bg, h, 4, Theme.Hex("#0b0706"), Theme.Hex("#0b0706"), 5, 3, 0.85f, 0.16f);
            var fillArea = Ui.Rect("Fill Area", bg).Fill();
            var fill = Ui.Rect("Fill", fillArea).Fill();
            Win.Cut(fill, h, 4, Theme.Hex("#7a531d"), Theme.Hex("#c4923f"), 5, 3, 0.6f, 0);
            var handleArea = Ui.Rect("Handle Area", bg).Fill();
            var handle = Ui.Image(handleArea, "Handle", new Color(0, 0, 0, 0.001f), null, true);
            handle.rectTransform.sizeDelta = new Vector2(48, 36);
            var rim = Ui.Image(handle.transform, "Rim", Theme.Hex("#120b06"), Theme.Rounded);
            rim.pixelsPerUnitMultiplier = 2.5f;
            rim.rectTransform.At(0, 0, 18, 30);
            var block = Win.Cut(Ui.Rect("Block", rim.transform).At(0, 0, 16, 28), 28, 3, Theme.Hex("#9a7030"), Theme.Hex("#d9ad5e"), 3, 2, 0.55f, 0);
            Ui.Image(rim.transform, "Notch", Theme.Hex("#120b06")).rectTransform.At(0, 0, 2, 28);
            var slider = bg.gameObject.AddComponent<Slider>();
            slider.fillRect = fill; slider.handleRect = handle.rectTransform; slider.targetGraphic = block;
            slider.minValue = 0; slider.maxValue = 1; slider.value = value;
            slider.onValueChanged.AddListener(v => { set(v); Store.SaveSettings(); });
            return slider;
        }

        /// <summary>The background music row's hint (names the levels that open the civilization's own tracks).</summary>
        static string MusicHint => Lang.F("Plays throughout the game, softer in a match. Your civilization's own music opens at levels {0} and {1}.", Balance.CivMusicLevels[0], Balance.CivMusicLevels[1]);

        /// <summary>The background music picker: ‹ arrow, the track's name in a well (and its place, e.g. 3 / 11), › arrow. It
        /// steps through the shared tracks and the player's civilization's own; a step to an open track saves it and the
        /// music crossfades to it, a locked one shows a lock and the level that opens it (nothing changes).</summary>
        static void TrackPicker(Transform t, float x, float y, float w, float h, int size)
        {
            var well = Win.Well(t, "Track");
            well.rectTransform.At(x + h + 8, y, w - 2 * (h + 8), h, 0, 1);
            var name = Ui.Label(well.transform, "Name", "", Theme.BodyBold, size, Win.Ivory, TextAnchor.MiddleCenter);
            name.rectTransform.Fill(12 + size + 6, 0, 12, 0);
            var lockIcon = Ui.Picture(well.transform, "Lock", Theme.Icon("lock"));
            lockIcon.color = Win.Muted;
            lockIcon.rectTransform.At(12, 0, size, size, 0, 0.5f);
            var civ = Store.Profile.Civ;
            int level = Store.Profile.Level;
            int view = MenuMusic.Index(MenuMusic.Resolve(Store.Settings.menuMusic, civ, level));
            void Show()
            {
                var tr = MenuMusic.Tracks[view];
                bool open = MenuMusic.Open(tr, civ, level);
                var shown = MenuMusic.Shown(civ);
                string label = Ui.Spaced(Lang.Upper(Lang.T(tr.Name)), 1);
                name.text = open
                    ? label + "   " + (System.Array.IndexOf(shown, view) + 1) + " / " + shown.Length
                    : label + "   " + Lang.F("Level {0}", tr.Level);
                name.color = open ? Win.Ivory : Win.Muted;
                lockIcon.enabled = !open;
            }
            void Step(int d)
            {
                view = MenuMusic.Step(view, d, civ);
                var tr = MenuMusic.Tracks[view];
                if (MenuMusic.Open(tr, civ, level))
                {
                    Store.Settings.menuMusic = tr.Key;
                    Store.SaveSettings();
                    Music.Refresh();
                }
                Show();
            }
            var prev = Win.Plate(t, "TrackPrev", "‹", false, () => Step(-1), size + 8);
            prev.GetComponent<RectTransform>().At(x, y, h, h, 0, 1);
            var next = Win.Plate(t, "TrackNext", "›", false, () => Step(1), size + 8);
            next.GetComponent<RectTransform>().At(x + w - h, y, h, h, 0, 1);
            Show();
        }
    }
}
