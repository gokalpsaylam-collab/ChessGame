// Settings, upright phone form (unity/PHONE-LAYOUT.md): one scrolling column of rows (caps label, hint under it,
// the control on the right or under the text), Audio then Gameplay; Privacy, Terms and Back in the foot bar.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class SettingsScreen
    {
        const float PW = Boot.PortraitW, Pad = Win.PPad, Inner = PW - 2 * Pad;

        void PaintUpright()
        {
            var s = Store.Settings;
            var f = Win.Build(root, Lang.T("Game settings"), Lang.T("Sound. Motion. Clarity."), Lang.T("Settings"), () => app.Show(ScreenId.Menu));
            var c = Win.BodyScroll(f, out var scroll);
            scroll.verticalNormalizedPosition = 1;
            float y = -18;

            y = Win.PSection(c, Lang.T("Audio"), y, Lang.T("Music, effects and the voice of your army."));
            // sound on/off: the same switch as the speaker plate on the main menu
            y = OnOff(c, Lang.T("Sound"), Lang.T("Music, effects and voices. The speaker on the main menu does the same."), y, s.soundOn, v => { s.soundOn = v; Music.Refresh(); });
            // volumes: label, then a full-width slider
            y = VolumeRow(c, Lang.T("Effects volume"), y, s.sfxVolume, v => s.sfxVolume = v);
            y = VolumeRow(c, Lang.T("Music volume"), y, s.musicVolume, v => { s.musicVolume = v; Music.Refresh(); });
            y = Rule(c, y + 4);

            // menu music: ‹ the track › (the pick plays at once, on this screen and the main menu)
            y = Row(c, Lang.T("Menu music"), Lang.T("Plays on the main menu. Your pick starts at once."), y, 0, false);
            TrackPicker(c, Pad, y, Inner, L.Touch, L.Min);
            y = Rule(c, y - L.Touch - 14);

            // piece sounds: three plates, name over its description
            y = Row(c, Lang.T("Piece sounds"), Lang.T("Choose a sound pack – a short preview plays."), y, 0, false);
            string[] packs = { "Classic Wood", "Marble", "Soft Felt" };
            string[] desc = { "Heavy wooden pieces, a deep round tok", "Weighted stone pieces, a firm clack", "Felt-based pieces, soft and deep" };
            for (int i = 0; i < 3; i++)
            {
                int idx = i;
                bool sel = s.soundPack == i;
                var b = Win.Plate(c, "Pack" + i, "", sel, () => { s.soundPack = idx; Store.SaveSettings(); Sfx.Preview((SoundPack)idx); Paint(); });
                b.GetComponent<RectTransform>().At(Pad, y, Inner, 84, 0, 1);
                var n = Ui.Label(b.transform, "Name", Ui.Spaced(Lang.Upper(Lang.T(packs[i])), 1), Theme.BodyBold, L.Min, sel ? Win.Ink : Theme.Hex("#e8dfcf"), TextAnchor.MiddleLeft);
                n.rectTransform.At(24, 14, Inner - 90, 28, 0, 0.5f);
                var d = Ui.Label(b.transform, "Desc", Lang.T(desc[i]), Theme.Name, L.Min, sel ? Theme.Hex("#4a3214") : Theme.Hex("#bfae92"), TextAnchor.MiddleLeft);
                d.rectTransform.At(24, -16, Inner - 90, 28, 0, 0.5f);
                var play = Ui.Label(b.transform, "Play", "▶", Theme.Name, 22, sel ? Win.Ink : Win.GoldHi, TextAnchor.MiddleCenter);
                play.rectTransform.At(-30, 0, 30, 30, 1, 0.5f);
                y -= 94;
            }
            y = Rule(c, y + 4);

            y = OnOff(c, Lang.T("Battle cries"), Lang.T("Each army calls \"Check!\" in its own language"), y, s.battleCries, v => s.battleCries = v);
            if (Net.Supported)
                y = OnOff(c, Lang.T("Opponent messages"), Lang.T("Show the quick messages your online opponent sends"), y, s.opponentPhrases, v => s.opponentPhrases = v);
            y = OnOff(c, Lang.T("Opening film"), Lang.T("The intro film plays when the game starts (once per launch)"), y, s.introVideo, v => s.introVideo = v);

            y = Win.PSection(c, Lang.T("Gameplay"), y - 18, Lang.T("How the board helps you read the game."));
            y = OnOff(c, Lang.T("Show legal moves"), Lang.T("Highlight the squares a piece can reach."), y, s.showLegalMoves, v => s.showLegalMoves = v);
            y = OnOff(c, Lang.T("Animations"), Lang.T("Moves slide and pieces react."), y, s.animations, v => s.animations = v);

            // interface language: two plates on the label's line
            float top = y;
            y = Row(c, Lang.T("Language"), Lang.T("Interface language"), y, 2 * 120 + 10, true);
            string[] codes = { "en", "tr" }, names = { "English", "Türkçe" };
            for (int i = 0; i < 2; i++)
            {
                string code = codes[i];
                var b = Win.Plate(c, "Lang" + code, names[i], Lang.Code == code, () => { s.language = code; Lang.Set(code); Store.SaveSettings(); Paint(); }, 16);
                b.GetComponent<RectTransform>().At(-Pad - (1 - i) * 130, top - 10, 120, 60, 1, 1);
            }

            // online server: the field across the column, Save beside it
            if (Net.Supported)
            {
                y = Row(c, Lang.T("Online server"), Lang.T("The game server's address, e.g. https://chess.example.com"), y, 0, false);
                var field = Win.Field(c, "Server", s.onlineServer, "https://…", 200);
                field.GetComponent<RectTransform>().At(Pad, y, Inner - 150, 64, 0, 1);
                field.textComponent.fontSize = L.Small;
                ((Text)field.placeholder).fontSize = L.Small;
                var save = Win.Plate(c, "SaveServer", Lang.T("Save"), true, () =>
                {
                    s.onlineServer = field.text.Trim();
                    s.serverChosen = true;
                    Store.SaveSettings();
                    app.Toast(s.onlineServer.Length > 0 ? Lang.T("Online server saved") : Lang.T("Online play is off"));
                    if (Net.Configured) Net.Connect();
                }, 16);
                save.GetComponent<RectTransform>().At(-Pad, y, 136, 64, 1, 1);
                y = Rule(c, y - 76);
            }

            // phone layout: Auto / On / Off under the text
            y = Row(c, Lang.T("Phone layout"), Lang.T("Larger board, text and buttons for small screens."), y, 0, false);
            string[] forms = { Lang.T("Auto"), Lang.T("On"), Lang.T("Off") };
            float pw = (Inner - 20) / 3;
            for (int i = 0; i < 3; i++)
            {
                int form = i;
                var b = Win.Plate(c, "Phone" + i, forms[i], s.phoneLayout == i, () => { s.phoneLayout = form; Store.SaveSettings(); app.Relayout(); }, L.Min);
                b.GetComponent<RectTransform>().At(Pad + i * (pw + 10), y, pw, L.Touch, 0, 1);
            }
            y -= L.Touch + 10;
            // what "Off" does on a phone, so the change of form is no surprise
            var offNote = Ui.Label(c, "PhoneOffNote", Lang.T("Off: the phone turns sideways and shows the desktop layout, scaled down."), Theme.Name, L.Small, Win.Muted, TextAnchor.UpperLeft, FontStyle.Italic);
            offNote.horizontalOverflow = HorizontalWrapMode.Wrap;
            offNote.rectTransform.At(Pad, y, Inner, 10, 0, 1);
            float noteH = offNote.preferredHeight + 4;
            offNote.rectTransform.sizeDelta = new Vector2(Inner, noteH);
            y -= noteH + 16;
            Win.EndScroll(c, y);

            Win.Status(f, Lang.T("Changes are saved instantly"), Lang.T("They apply to every match and every civilization."));
            Win.Actions(f, (Lang.T("Privacy"), false, () => app.OpenLegal(LegalPage.Privacy)), (Lang.T("Terms"), false, () => app.OpenLegal(LegalPage.Terms)),
                (Lang.T("Back"), true, () => app.Show(ScreenId.Menu)));
        }

        /// <summary>A row's caps label and hint; <paramref name="controlW"/> is kept free at the right. With
        /// <paramref name="closed"/> the row ends with its rule (the control sits beside the text), else the y
        /// under the text is returned for a control below it.</summary>
        static float Row(Transform c, string label, string hint, float y, float controlW, bool closed)
        {
            float tw = Inner - (controlW > 0 ? controlW + 16 : 0);
            var l = Ui.Label(c, "L" + label, Ui.Spaced(Lang.Upper(label), 1), Theme.BodyBold, L.Min, Win.Ivory, TextAnchor.MiddleLeft);
            l.rectTransform.At(Pad, y - 4, tw, 30, 0, 1);
            float yb = y - 40;
            if (hint.Length > 0) yb = Win.Para(c, "H" + label, hint, Pad, y - 36, tw, L.Min, Win.Muted);
            if (!closed) return yb - 6;
            return Rule(c, Mathf.Min(yb, y - 10 - 60) - 12);
        }

        /// <summary>A volume: its caps label, then a slider across the column (saved as it moves).</summary>
        static float VolumeRow(Transform c, string label, float y, float value, System.Action<float> set)
        {
            var vl = Ui.Label(c, "L" + label, Ui.Spaced(Lang.Upper(label), 1), Theme.BodyBold, L.Min, Win.Ivory, TextAnchor.MiddleLeft);
            vl.rectTransform.At(Pad, y - 4, Inner, 30, 0, 1);
            VolumeSlider(c, label, Pad + 14, y - 58, Inner - 28, 10, 40, value, set);
            return y - 92;
        }

        static float Rule(Transform c, float y)
        {
            var r = Ui.Image(c, "Rule", Win.LineSoft);
            r.rectTransform.At(Pad, y, Inner, 1, 0, 1);
            return y - 18;
        }

        float OnOff(Transform c, string label, string hint, float y, bool value, System.Action<bool> set)
        {
            var b = Win.Plate(c, "T" + label, Lang.T(value ? "On" : "Off"), value, () => { set(!value); Store.SaveSettings(); Paint(); }, 16);
            b.GetComponent<RectTransform>().At(-Pad, y - 8, 112, 60, 1, 1);
            return Row(c, label, hint, y, 112, true);
        }
    }
}
