// The first screen of a new player, right after the opening film: enter with Apple, with Google, or as a guest.
//   guest                         → the profile form (OnboardingScreen)
//   a new account                 → the profile form; the profile is saved to the account
//   an account that has a profile → it is loaded, straight to the main menu
// The guest plate never waits for the server, so the game also starts offline.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public class WelcomeScreen : ScreenBase
    {
        const string Consent = "By continuing you accept the terms of use, confirm you have read the privacy policy and that you are at least 13 or have a parent's permission.";
        const string Why = "With an account your progress is saved, follows you to every device, and Ranked opens. Guests can sign in later.";

        NetClient net;
        SignInFlow flow;
        bool busy, loading, loadFailed;
        string error;

        public override void Build()
        {
            // no socket yet: it would give the guest a name before the player has picked one
            net = Net.Client;
            flow = new SignInFlow(net, Ended);
            Paint();
            Open();
        }

        public override void Leave() => flow?.Close();

        public override bool OnEscape()
        {
            if (flow.Pending) { flow.Cancel(); Paint(); }
            return true;
        }

        public override void Tick() => flow.Tick();

        /// <summary>Signed in earlier but closed before the profile was made: go on from there; else which providers there are.</summary>
        async void Open()
        {
            await net.CheckSession();
            if (root == null) return;
            if (net.Account != null) { Continue(); return; }
            LoadProviders();
        }

        async void LoadProviders()
        {
            flow.Forget();
            error = null;
            Paint();
            await flow.Load();
            if (root != null) Paint();
        }

        async void SignIn(string provider)
        {
            if (busy || flow.Pending) return;
            busy = true; error = null;
            Paint();
            var r = await flow.Start(provider);
            busy = false;
            if (root == null) return;
            if (!r.Ok) error = AccountScreen.ErrorText(r);
            Paint();
        }

        void Ended(ApiResult r, string state)
        {
            if (root == null) return;
            if (r.Ok) { Continue(); return; }
            error = r.Error == "cancelled" ? null : AccountScreen.ErrorText(r);
            Paint();
        }

        /// <summary>Signed in: the account's profile if it has one, else the profile form.</summary>
        async void Continue()
        {
            loading = true; loadFailed = false; error = null;
            Paint();
            var first = await CloudSync.LoadFirst();
            if (root == null) return;
            loading = false;
            if (first == CloudSync.First.Failed) { loadFailed = true; Paint(); return; }
            if (first == CloudSync.First.Restored)
            {
                app.MatchPlayerCiv = Store.Profile.Civ;
                app.MatchAiCiv = Store.Profile.Civ == Civ.Roman ? Civ.Turkish : Civ.Roman;
                app.Show(ScreenId.Menu);
                app.Toast(Lang.T("Signed in. Welcome back!"));
                return;
            }
            var name = net.Me?.Name;
            OnboardingScreen.Prefill = string.IsNullOrEmpty(name) || name == "Guest" ? null : name;
            app.Show(ScreenId.Onboarding);
        }

        // ───────────────────────── painting ─────────────────────────

        void Paint()
        {
            Ui.Clear(root);
            // the painting stays in view; it darkens towards the brand and the dock
            var veil = Ui.Image(root, "Veil", Color.white, Theme.Gradient(true, 0,
                new Color(0.03f, 0.02f, 0.015f, 0.8f), new Color(0.03f, 0.02f, 0.015f, 0.45f), new Color(0.03f, 0.02f, 0.015f, 0.12f), new Color(0.03f, 0.02f, 0.015f, 0.7f)));
            veil.rectTransform.Fill();
            veil.Bleed();
            float w = Compact ? Boot.PortraitW : 680;
            float dockH = Dock(w);
            Brand(dockH);
            Languages();
        }

        void Brand(float dockH)
        {
            // centred in the room above the dock
            var box = Ui.Rect("Brand", root);
            box.Place(new Vector2(0, 0), new Vector2(1, 1), new Vector2(0.5f, 1), Vector2.zero, new Vector2(0, -dockH - (Compact ? 0 : 40)));
            float k = Compact ? 1f : 1.15f;
            // a soft shadow behind the name, so the painting does not run through it
            Ui.Image(box, "Shade", new Color(0.02f, 0.015f, 0.01f, 0.85f), Theme.Art("Ui/soft-light")).rectTransform.At(0, 24 * k, 820 * k, 460 * k);
            var crown = Ui.Picture(box, "Crown", Theme.Art("Ui/crown"));
            crown.rectTransform.At(0, 104 * k, 76 * k, 76 * k);
            var a = Ui.Label(box, "Chess", Ui.Track("CHESS", 0.22f), Theme.Display, Mathf.RoundToInt(62 * k), Win.GoldHi, TextAnchor.MiddleCenter);
            a.rectTransform.At(0, 34 * k, 580 * k, 76 * k);
            var b = Ui.Label(box, "Civilizations", Ui.Track("CIVILIZATIONS", 0.16f), Theme.Display, Mathf.RoundToInt(37 * k), Win.Ivory, TextAnchor.MiddleCenter);
            b.rectTransform.At(0, -26 * k, 580 * k, 50 * k);
            foreach (var t in new[] { a, b })
            {
                var sh = t.gameObject.AddComponent<Shadow>();
                sh.effectColor = new Color(0, 0, 0, 0.75f); sh.effectDistance = new Vector2(0, -3);
            }
            var rule = Ui.Image(box, "Rule", Color.white, GoldFade);
            rule.rectTransform.At(0, -62 * k, 360 * k, 2);
            var tag = Ui.Label(box, "Tag", Lang.T("One identity. A world of civilizations."), Theme.Name, Mathf.RoundToInt(L.Small * k), Theme.Hex("#e2d3b6"), TextAnchor.MiddleCenter, FontStyle.Italic);
            tag.rectTransform.At(0, -88 * k, 560 * k, 32 * k);
        }

        static Sprite GoldFade => Theme.Gradient(false, 0, new Color(0.49f, 0.36f, 0.15f, 0), Theme.Hex("#7c5d26"), Theme.Hex("#d8b46c"), Theme.Hex("#7c5d26"), new Color(0.49f, 0.36f, 0.15f, 0));

        void Languages()
        {
            for (int i = 0; i < 2; i++)
            {
                var code = i == 0 ? "tr" : "en";
                bool on = Lang.Tr == (i == 0);
                var b = Win.Plate(root, "Lang-" + code, code.ToUpperInvariant(), on, () => { Store.Settings.language = code; Lang.Set(code); Store.SaveSettings(); Paint(); }, 15);
                b.GetComponent<RectTransform>().At(-Win.PPad - (1 - i) * 74, -16, 66, 52, 1, 1);
            }
        }

        /// <summary>The stone dock with the ways in; returns its height.</summary>
        float Dock(float w)
        {
            const float Pad = Win.PPad;
            float inner = w - 2 * Pad, plateH = L.Touch + 8, step = plateH + 14;
            var dock = Win.Tiled(root, "Dock", Win.StoneTile, Theme.Hex("#8a8290"), true);
            var tint = Ui.Image(dock.transform, "Tint", Color.white, Theme.Gradient(true, 0, new Color(1, 0.94f, 0.82f, 0.05f), new Color(0, 0, 0, 0.12f), new Color(0, 0, 0, 0)));
            tint.rectTransform.Fill();
            var c = dock.transform;

            float y = -26;
            var head = Ui.Label(c, "Head", Ui.Spaced(Lang.Upper(Lang.T("Choose how to enter")), 1), Theme.Display, L.Body, Win.Ivory, TextAnchor.MiddleCenter);
            head.rectTransform.At(0, y, inner, 34, 0.5f, 1);
            y -= 50;

            if (loading)
            {
                var box = Ui.Image(c, "Loading", Theme.Hex("#0a0705", 0.45f), Theme.Rounded);
                box.rectTransform.At(Pad, y, inner, 3 * step + 26, 0, 1);
                var t = Ui.Label(box.transform, "Text", Lang.T("Loading your profile…"), Theme.Name, L.Body, Win.Ivory, TextAnchor.MiddleCenter);
                t.rectTransform.Fill(20, 0, 20, 0);
                y -= 3 * step + 26 + 14;
            }
            else
            {
                if (flow.Pending)
                {
                    flow.WaitBox(c, Pad, y, inner, 2 * step - 14, L.Small, Paint);
                    y -= 2 * step;
                }
                else if (loadFailed)
                {
                    y = Centre(c, "Failed", Lang.T("You are signed in, but your profile could not be loaded. Check your connection and try again."), y, inner, L.Small, Theme.Danger) - 8;
                    Win.Plate(c, "Retry", Lang.T("Try again"), true, Continue, L.Min).GetComponent<RectTransform>().At(Pad, y, inner, plateH, 0, 1);
                    y -= step;
                }
                else
                {
                    foreach (var p in SignInAvailability.Methods) { flow.Plate(c, p, Pad, y, inner, plateH, L.Body, !busy, SignIn); y -= step; }
                    // while the providers are asked for there is nothing to read; only a real problem is said
                    var status = flow.Providers == null ? null : flow.Status();
                    if (error != null || status != null)
                    {
                        y = Centre(c, "Status", error ?? status, y + 2, inner, L.Min, Theme.Danger);
                        if (error == null)
                        {
                            Win.Plate(c, "Retry", Lang.T("Try again"), false, LoadProviders, 15).GetComponent<RectTransform>().At(0, y, 220, 52, 0.5f, 1);
                            y -= 62;
                        }
                    }
                }

                // ── or ──
                var or = Ui.Label(c, "Or", Lang.T("or"), Theme.Name, L.Small, Win.Muted, TextAnchor.MiddleCenter, FontStyle.Italic);
                or.rectTransform.At(0, y + 2, 90, 26, 0.5f, 1);
                float rw = (inner - 100) / 2;
                Ui.Image(c, "OrL", Theme.Hex("#8a6a3a", 0.55f)).rectTransform.At(Pad, y - 11, rw, 1, 0, 1);
                Ui.Image(c, "OrR", Theme.Hex("#8a6a3a", 0.55f)).rectTransform.At(-Pad, y - 11, rw, 1, 1, 1);
                y -= 38;

                var guest = Win.Plate(c, "Guest", Lang.T("Continue as a guest"), false, () => app.Show(ScreenId.Onboarding), L.Min);
                guest.GetComponent<RectTransform>().At(Pad, y, inner, plateH, 0, 1);
                guest.interactable = !busy && !flow.Pending;
                SignInFlow.Medallion(guest, plateH, Theme.Hex("#2a211a"), Theme.Icon("user"), Win.GoldHi, 0.24f);
                y -= step;
            }

            y = Centre(c, "Why", Lang.T(Why), y - 2, inner, L.Min, Win.Text) - 6;
            y = Centre(c, "Consent", Lang.T(Consent), y, inner, L.Min - 2, Win.Muted, FontStyle.Italic) - 2;
            float lw = (inner - 12) / 2;
            Link(c, "Terms", Lang.T("Terms of use"), LegalPage.Terms, Pad, y, lw);
            Link(c, "Privacy", Lang.T("Privacy policy"), LegalPage.Privacy, Pad + lw + 12, y, lw);
            y -= 60;

            float h = -y;
            if (Compact) dock.rectTransform.Place(new Vector2(0, 0), new Vector2(1, 0), new Vector2(0.5f, 0), Vector2.zero, new Vector2(0, h));
            else dock.rectTransform.At(0, 40, w, h, 0.5f, 0);
            dock.Bleed();
            var gold = Ui.Image(c, "GoldRule", Color.white, GoldFade);
            gold.rectTransform.Place(new Vector2(0, 1), new Vector2(1, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(0, 3));
            var gem = Ui.Image(c, "Gem", Win.GoldHi);
            gem.rectTransform.Place(new Vector2(0.5f, 1), new Vector2(0.5f, 1), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(12, 12));
            gem.rectTransform.localRotation = Quaternion.Euler(0, 0, 45);
            return h;
        }

        static float Centre(Transform c, string name, string text, float y, float inner, int size, Color color, FontStyle style = FontStyle.Normal)
        {
            float next = Win.Para(c, name, text, Win.PPad, y, inner, size, color, style);
            c.Find(name).GetComponent<Text>().alignment = TextAnchor.UpperCenter;
            return next;
        }

        void Link(Transform c, string name, string label, LegalPage page, float x, float y, float w)
        {
            var b = Ui.Button(c, name, label, Ui.ButtonKind.Quiet, () => app.OpenLegal(page), L.Min);
            b.GetComponent<RectTransform>().At(x, y, w, 48, 0, 1);
        }
    }
}
