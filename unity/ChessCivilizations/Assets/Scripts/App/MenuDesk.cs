// The main menu on desktop and tablets, built to the web game's menu (src/styles.css, .mm3, v25–v29):
//  · a 64-unit top bar: pawn mark, brand, PLAY / RANKED tabs, the nameplate (avatar, name, and under it the
//    civilization), a hairline, exit;
//  · a bronze cornice right under the bar with a star in the middle;
//  · two worn cloth banners hanging straight from it (left 2.6–31.6 %, right 68.4–97.4 % of the width, the swallow
//    tail a little below 60 % of the height; Ranked crimson, Achievement blue, see-through, swaying slowly), each
//    holding a leaderboard as a Hall of Champions (MenuHall.cs: Ranked by MMR, Achievement by points) from the server;
//  · the bottom menu (Menu.Bottom.cs).
// Sizes are the web game's at 1920 × 1080; the canvas is 1080 units high, so the layout matches at 16:9 and
// stretches with the width on wider screens.
using System.Collections.Generic;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public partial class MenuScreen
    {
        // the web menu's colours (--w-*)
        static readonly Color WIvory = Theme.Hex("#efe4cf"), WMuted = Theme.Hex("#a3927b"), WGold = Theme.Hex("#c99a4e"),
            WGoldHi = Theme.Hex("#e3c287"), Brand = Theme.Hex("#ead7ad"), PlateInk = Theme.Hex("#2f1f0b"), PlateText = Theme.Hex("#e8dfcf"),
            BoardGold = Theme.Hex("#f2cf86"), Amber = Theme.Hex("#ffd08a");
        const float TopH = 64, CorniceH = 14, BayTop = TopH + CorniceH;
        /// <summary>The banners' base height (web: --bh = 60vh − bar − cornice); the cloth hangs 1.16 × this.</summary>
        static float BayH => 0.60f * Boot.RefH - TopH - CorniceH;

        Text tabPlay, tabRanked;

        void BuildRegular(Profile p)
        {
            Cornice();
            Bay(true);
            Bay(false);
            BuildDock();
            DeskTopBar(p);   // last: its civilization list opens over the bays
            PaintTab();
            RefreshBoards(true);
        }

        // ───────── top bar ─────────
        void DeskTopBar(Profile p)
        {
            var bar = Win.Tiled(root, "TopBar", Win.StoneTile, Theme.Hex("#6b6470"));
            bar.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, TopH));
            bar.raycastTarget = true;
            var tint = Ui.Image(bar.transform, "Tint", Color.white, Theme.Gradient(true, 0, new Color(0.078f, 0.063f, 0.051f, 0.97f), new Color(0.051f, 0.043f, 0.035f, 0.97f)));
            tint.rectTransform.Fill();
            bar.Bleed();

            var mark = Ui.Picture(bar.transform, "Mark", Theme.Art("Ui/pawn-mark"));
            mark.rectTransform.At(48, 0, 52, 52, 0, 0.5f);
            var brand = Ui.Label(bar.transform, "Brand", Ui.Spaced("CHESS CIVILIZATIONS", 1), Theme.Display, 24, Brand, TextAnchor.MiddleLeft);
            brand.horizontalOverflow = HorizontalWrapMode.Overflow;
            brand.rectTransform.At(116, 0, 400, 40, 0, 0.5f);
            Shade(brand, 0.8f, 2);

            // the tabs start 64 units after the brand
            float tabX = 116 + brand.preferredWidth + 64 - 16;
            tabPlay = DeskTab(bar.rectTransform, "TabPlay", Lang.T("Play"), ref tabX, () => { rankedTab = false; PaintTab(); });
            tabRanked = DeskTab(bar.rectTransform, "TabRanked", Lang.T("Ranked"), ref tabX, () => { rankedTab = true; PaintTab(); });

            // exit at the right edge, a hairline 64 units before it, the nameplate 82 units before the hairline
            float right = 40;
            if (HasQuit)
            {
                var qb = BarIcon(bar.rectTransform, "Exit", "exit", right);
                qb.onClick.AddListener(() =>
                {
                    Sfx.Play(SoundName.Select);
                    if (Application.platform == RuntimePlatform.WebGLPlayer) app.Toast(Lang.T("To leave the game, close this browser tab."));
                    else app.Confirm(Lang.T("Quit Chess Civilizations?"), Lang.T("Quit"), Application.Quit);
                });
                right += 38 + 18;
            }
            var sep = Ui.Image(bar.transform, "Sep", Color.white, Theme.Gradient(true, 0, new Color(0.79f, 0.6f, 0.31f, 0), new Color(0.79f, 0.6f, 0.31f, 0.6f), new Color(0.79f, 0.6f, 0.31f, 0)));
            sep.rectTransform.At(-right, 0, 1, 29, 1, 0.5f);
            right += 1 + 82;
            Nameplate(bar.rectTransform, p, right);
        }

        /// <summary>A small muted icon button on the top bar, <paramref name="right"/> units from its right edge.</summary>
        Button BarIcon(RectTransform bar, string name, string icon, float right)
        {
            var hit = Ui.Image(bar, name, new Color(0, 0, 0, 0.001f), null, true);
            hit.rectTransform.At(-right, 0, 38, 38, 1, 0.5f);
            var ic = Ui.Picture(hit.transform, "Icon", Theme.Icon(icon));
            ic.color = WMuted;
            ic.rectTransform.At(0, 0, 18, 18);
            var b = hit.gameObject.AddComponent<Button>();
            b.targetGraphic = ic;
            Hover(b, WMuted, WIvory);
            return b;
        }

        /// <summary>The speaker as the sound is now: waves while on, crossed out while off.</summary>
        static string SoundIcon => Store.Settings.soundOn ? "sound" : "sound-off";

        /// <summary>Sound on/off (music, effects and voices together); saved at once.</summary>
        void ToggleSound(Image icon)
        {
            var s = Store.Settings;
            s.soundOn = !s.soundOn;
            Store.SaveSettings();
            Music.Refresh();
            icon.sprite = Theme.Icon(SoundIcon);
            if (s.soundOn) Sfx.Play(SoundName.Select);
            app.Toast(Lang.T(s.soundOn ? "Sound on" : "Sound off"));
        }

        /// <summary>The avatar in a thin gold ring; beside it, on one left edge, the name and the civilization.</summary>
        void Nameplate(RectTransform bar, Profile p, float right)
        {
            const float Av = 48, Gap = 14, Rosette = 22;
            var who = Ui.Rect("Who", bar);
            var name = Ui.Label(who, "Name", p.DisplayName, Theme.BodyBold, 17, WIvory, TextAnchor.MiddleLeft);
            name.horizontalOverflow = HorizontalWrapMode.Overflow;
            float nameW = Mathf.Min(220, name.preferredWidth + 2), room = SocialUi.MarkRoom(Social.Me?.Fair, Rosette);
            var civName = Ui.Label(who, "CivName", Lang.T(Catalog.Get(p.Civ).Name), Theme.Name, 14, Theme.Hex("#d9c39a"), TextAnchor.MiddleLeft);
            civName.horizontalOverflow = HorizontalWrapMode.Overflow;
            float civNameW = Mathf.Min(180, civName.preferredWidth + 2), civW = 18 + 6 + civNameW + 4;
            float textW = Mathf.Max(nameW + room, civW), whoW = Av + Gap + textW;
            who.At(-right, 0, whoW, Av, 1, 0.5f);

            var avatar = Ui.Image(who, "Avatar", new Color(0, 0, 0, 0.001f), null, true);
            avatar.rectTransform.At(0, 0, Av, Av, 0, 0.5f);
            var worn = Catalog.Worn(p.frameId);
            if (worn != null) PlayerFrame.Round(avatar.transform, "Ring", Theme.Avatar(p.Civ, p.avatar), Av, worn, Theme.Hex(Catalog.Get(p.Civ).Primary), true).Fill();
            else Medallion(avatar.transform, "Ring", Theme.Avatar(p.Civ, p.avatar), Av).Fill();
            var ab = avatar.gameObject.AddComponent<Button>();
            ab.transition = Selectable.Transition.None;
            ab.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });

            name.raycastTarget = true;
            name.rectTransform.At(Av + Gap, 11.5f, nameW, 22, 0, 0.5f);
            markName = f =>
            {
                // the block grows to the left, into the gap beside it, when the place arrives after the menu is up
                float r = SocialUi.MarkRoom(f, Rosette);
                who.sizeDelta = new Vector2(Av + Gap + Mathf.Max(nameW + r, civW), Av);
                SocialUi.Mark(name, null, Rosette);
                name.rectTransform.At(Av + Gap, 11.5f, nameW + r, 22, 0, 0.5f);
                SocialUi.Mark(name, f, Rosette);
            };
            markName(Social.Me?.Fair);
            var nb = name.gameObject.AddComponent<Button>();
            nb.targetGraphic = name;
            Hover(nb, WIvory, WGoldHi);
            nb.onClick.AddListener(() => { Sfx.Play(SoundName.Select); app.Show(ScreenId.Profile); });

            // the civilization, chosen with the profile: flag (its emblem tile) and name
            var sel = Ui.Image(who, "Civilization", new Color(0, 0, 0, 0));
            sel.rectTransform.At(Av + Gap - 2, -11.5f, civW, 22, 0, 0.5f);
            var flag = Ui.Picture(sel.transform, "Flag", Theme.Emblem(p.Civ));
            flag.rectTransform.At(2, 0, 18, 18, 0, 0.5f);
            civName.transform.SetParent(sel.transform, false);
            civName.raycastTarget = false;
            civName.rectTransform.At(2 + 18 + 6, 0, civNameW, 20, 0, 0.5f);
        }

        Text DeskTab(RectTransform bar, string name, string text, ref float x, UnityEngine.Events.UnityAction act)
        {
            var t = Ui.Label(bar, name, Ui.Track(Lang.Upper(text), 0.2f), Theme.Name, 16, WMuted, TextAnchor.MiddleCenter);
            t.horizontalOverflow = HorizontalWrapMode.Overflow;
            float w = t.preferredWidth + 32;
            t.rectTransform.At(x, 0, w, TopH, 0, 0.5f);
            x += w + 40;
            var under = Ui.Image(t.transform, "Underline", Color.white, Theme.Gradient(false, 0, new Color(0.61f, 0.46f, 0.2f, 0), Theme.Hex("#9c7634"), Theme.Hex("#e3c287"), Theme.Hex("#9c7634"), new Color(0.61f, 0.46f, 0.2f, 0)));
            under.rectTransform.Place(new Vector2(0.12f, 0), new Vector2(0.88f, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, 2));
            t.raycastTarget = true;
            var b = t.gameObject.AddComponent<Button>();
            b.transition = Selectable.Transition.None;
            b.onClick.AddListener(() => { Sfx.Play(SoundName.Select); act(); });
            return t;
        }

        // ───────── the cornice and the two bays ─────────
        void Cornice()
        {
            var cor = Ui.Rect("Cornice", root);
            cor.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -TopH), new Vector2(0, CorniceH));
            var shadow = Ui.Image(cor, "Shadow", Color.white, Theme.Gradient(true, 0, new Color(0, 0, 0, 0.6f), new Color(0, 0, 0, 0)));
            shadow.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, 12));
            // bands from the top: a light line, bronze, a dark groove, a bright bead, deep bronze, shadow
            (float from, float to, string hex)[] bands = { (0, 1, "#f0cd8c"), (1, 0.22f * CorniceH, "#b07c40"), (0.22f * CorniceH, 0.3f * CorniceH, "#6f4a22"),
                (0.3f * CorniceH, 0.34f * CorniceH, "#c18c4c"), (0.34f * CorniceH, 0.7f * CorniceH, "#57391b"), (0.7f * CorniceH, CorniceH, "#2b1c0e") };
            foreach (var (from, to, hex) in bands)
            {
                var b = Ui.Image(cor, "Band", Theme.Hex(hex));
                b.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 1), new Vector2(0, -from), new Vector2(0, to - from));
            }
            var star = Ui.Image(cor, "Star", Color.white, Star);
            star.rectTransform.At(0, CorniceH / 2 - 44 * 0.12f, 44, 44, 0.5f, 1);
            star.rectTransform.pivot = new Vector2(0.5f, 0.5f);
            star.rectTransform.anchoredPosition = new Vector2(0, -CorniceH / 2 - 44 * 0.12f);
        }

        void Bay(bool ranked)
        {
            // a worn cloth banner hanging straight from the cornice (web: .mm-board 2.6–31.6 % / 68.4–97.4 %, height × 1.16)
            float a0 = ranked ? 0.026f : 0.684f, a1 = a0 + 0.29f;
            float width = Mathf.Max(Boot.RefW, root.rect.width > 0 ? root.rect.width : Boot.RefW) * 0.29f, height = BayH * 1.16f;
            var bay = Ui.Rect(ranked ? "RankedBoard" : "AchievementBoard", root);
            bay.Place(new Vector2(a0, 1), new Vector2(a1, 1), new Vector2(0.5f, 1), new Vector2(0, -BayTop), new Vector2(0, height));

            // the cloth (88 % of the board's width, as the web's inset 0 6 %): see-through weave, frayed sides, a swallow tail;
            // it sways from the top
            var cloth = Ui.Picture(bay, "Cloth", Theme.Art(ranked ? "Ui/banner-cloth-ranked" : "Ui/banner-cloth-achievement"));
            cloth.preserveAspect = false;
            cloth.rectTransform.Place(new Vector2(0.06f, 0), new Vector2(0.94f, 1), new Vector2(0.5f, 1), Vector2.zero, Vector2.zero);
            cloth.gameObject.AddComponent<ClothSway>();

            // inside: the Hall of Champions (MenuHall.cs), padded as the web's 2.6u 4.4u 7.6u
            float u = Mathf.Min(width / 46.8f, height / 58f);
            var hall = Ui.Rect("HallArea", bay);
            hall.Fill(4.4f * u, 2.6f * u, 4.4f * u, 7.6f * u);
            BuildHall(hall, ranked, width - 8.8f * u, height - 10.2f * u, u);
        }

        // ───────── the leaderboards' data ─────────
        /// <summary>The last boards the server sent (kept across menu visits, as the web game keeps them).</summary>
        static Boards boards;
        static int menuBuild;
        float nextBoards;
        const float BoardRefresh = 20f;

        async void RefreshBoards(bool first = false)
        {
            nextBoards = Time.unscaledTime + BoardRefresh;
            int build = first ? ++menuBuild : menuBuild;
            if (!Net.Configured) { PaintBoards("offline"); return; }
            if (first && boards == null) PaintBoards("loading");
            else if (first) PaintBoards("ready");
            await Net.Client.ReportAchievementPoints(Store.Profile.progress.achievementPoints);
            var b = await Net.Client.Leaderboard();
            if (build != menuBuild || root == null || cells[0] == null) return;
            if (b != null) { boards = b; Social.TakeBoards(b); }
            PaintBoards(b != null ? "ready" : "offline");
        }

        public override void Tick()
        {
            if (cells[0] != null && Time.unscaledTime >= nextBoards) RefreshBoards();
        }

        /// <summary>A board name as the web shows it: control characters out, spaces folded, at most 18 letters.</summary>
        static string Clean(string s)
        {
            var sb = new System.Text.StringBuilder();
            bool space = false;
            foreach (var ch in s ?? "")
            {
                if (char.IsControl(ch)) continue;
                if (char.IsWhiteSpace(ch)) { space = sb.Length > 0; continue; }
                if (space) { sb.Append(' '); space = false; }
                sb.Append(ch);
            }
            var t = sb.ToString();
            return t.Length > 18 ? t.Substring(0, 18) : t;
        }

        // ───────── small parts ─────────
        static void Shade(Text t, float alpha, float drop, Color? color = null)
        {
            var c = color ?? Color.black;
            var s = t.gameObject.AddComponent<Shadow>();
            s.effectColor = new Color(c.r, c.g, c.b, alpha);
            s.effectDistance = new Vector2(0, -drop / 2);
        }

        static Sprite glowSprite, starSprite, diamondSprite, chevronDown, chevronUp;

        /// <summary>A texture drawn per pixel with S × S samples: `shade(x, y)` gives the colour at a point (y from the top).</summary>
        internal static Sprite Draw(int w, int h, System.Func<float, float, Color> shade, float ppu = 100, Vector4 border = default, int S = 4)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false) { filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
            var px = new Color[w * h];
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                {
                    float r = 0, g = 0, b = 0, a = 0;
                    for (int sy = 0; sy < S; sy++)
                        for (int sx = 0; sx < S; sx++)
                        {
                            var c = shade(x + (sx + 0.5f) / S, y + (sy + 0.5f) / S);
                            r += c.r * c.a; g += c.g * c.a; b += c.b * c.a; a += c.a;
                        }
                    px[(h - 1 - y) * w + x] = a > 0 ? new Color(r / a, g / a, b / a, a / (S * S)) : new Color(0, 0, 0, 0);
                }
            tex.SetPixels(px);
            tex.Apply();
            return Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), ppu, 0, SpriteMeshType.FullRect, border);
        }

        /// <summary>The cornice star: four long rays and a soft warm glow.</summary>
        static Sprite Star => starSprite != null ? starSprite : starSprite = Draw(88, 88, (x, y) =>
        {
            float dx = (x - 44) / 44, dy = (y - 44) / 44, r = Mathf.Sqrt(dx * dx + dy * dy);
            float ray = Mathf.Max(Mathf.Clamp01(1 - Mathf.Abs(dx) / (0.16f * (1 - Mathf.Abs(dy)) + 0.001f)) * (1 - Mathf.Abs(dy)),
                Mathf.Clamp01(1 - Mathf.Abs(dy) / (0.16f * (1 - Mathf.Abs(dx)) + 0.001f)) * (1 - Mathf.Abs(dx)));
            float glow = Mathf.Clamp01(1 - r / 0.55f);
            float a = Mathf.Clamp01(Mathf.Max(ray * 1.4f, glow * glow * 0.9f));
            var c = Color.Lerp(Theme.Hex("#f3c47a"), Theme.Hex("#fff6d8"), Mathf.Clamp01(1 - r * 2.2f));
            c.a = a;
            return c;
        });

        /// <summary>The windows' diamond (w-gem): a small gold lozenge with a glow.</summary>
        static Sprite Diamond => diamondSprite != null ? diamondSprite : diamondSprite = Draw(32, 32, (x, y) =>
        {
            float dx = Mathf.Abs(x - 16) / 16, dy = Mathf.Abs(y - 16) / 16, d = dx + dy;
            if (d > 1) return new Color(0.94f, 0.77f, 0.38f, Mathf.Clamp01(1.25f - d) * 0.6f);
            float t = Mathf.Clamp01(((x - 16) + (y - 16)) / 32 + 0.5f);
            var c = t < 0.6f ? Color.Lerp(Theme.Hex("#fff0bf"), Theme.Hex("#c3923d"), t / 0.6f) : Color.Lerp(Theme.Hex("#c3923d"), Theme.Hex("#7d5a1c"), (t - 0.6f) / 0.4f);
            c.a = Mathf.Clamp01((1 - d) * 16);
            return c;
        });

        /// <summary>A small chevron (open: pointing up).</summary>
        static Sprite Chevron(bool up)
        {
            if (up && chevronUp != null) return chevronUp;
            if (!up && chevronDown != null) return chevronDown;
            var s = Draw(32, 32, (x, y) =>
            {
                float yy = up ? 32 - y : y;   // down: a V
                float cx = Mathf.Abs(x - 16);   // the V's arms rise 0.75 per unit out
                float d = Mathf.Abs(yy - (24 - cx * 0.75f - 2));
                bool arm = cx <= 12 && d <= 2.2f;
                return new Color(1, 1, 1, arm ? 1 : 0);
            });
            if (up) chevronUp = s; else chevronDown = s;
            return s;
        }

        /// <summary>A soft rectangle that fades out over its 24-pixel border (9-sliced): drop shadows and glows.</summary>
        static Sprite GlowSprite
        {
            get
            {
                if (glowSprite != null) return glowSprite;
                const int N = 64, B = 24;
                var tex = new Texture2D(N, N, TextureFormat.RGBA32, false) { filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
                for (int y = 0; y < N; y++)
                    for (int x = 0; x < N; x++)
                    {
                        float dx = Mathf.Max(0, Mathf.Max(B - x - 0.5f, x + 0.5f - (N - B)));
                        float dy = Mathf.Max(0, Mathf.Max(B - y - 0.5f, y + 0.5f - (N - B)));
                        float d = Mathf.Sqrt(dx * dx + dy * dy) / B;
                        float a = Mathf.Clamp01(1 - d);
                        tex.SetPixel(x, y, new Color(1, 1, 1, a * a));
                    }
                tex.Apply();
                glowSprite = Sprite.Create(tex, new Rect(0, 0, N, N), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, new Vector4(B, B, B, B));
                return glowSprite;
            }
        }
    }
}
