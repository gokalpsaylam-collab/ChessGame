// The shop: one pack, the civilization change ($2.99; web: src/ui/ShopView.ts). The screen says what changes, what stays
// and that it works once. The player chooses the new civilization first; "Buy" opens the store's sheet and the change is
// applied right after; a change that was bought and not used yet is applied with one plate.
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public class ShopScreen : ScreenBase
    {
        /// <summary>The screen the way back leads to.</summary>
        public static ScreenId BackTo = ScreenId.Menu;

        enum State { Loading, Ready, Offline }
        State state = State.Loading;
        int credits;
        int pick = -1;
        bool busy;
        /// <summary>The server cannot check this store's purchases: nobody is asked to pay.</summary>
        bool closed;
        string error;

        public override void Build()
        {
            Iap.Changed += OnStore;
            Iap.LoadPrice();
            Paint();
            Load();
        }

        public override void Leave() => Iap.Changed -= OnStore;
        public override bool OnEscape() { if (!busy) app.Show(BackTo); return true; }

        void OnStore() { if (root != null && !busy) Load(); }

        async void Load()
        {
            var r = await Net.Client.Shop();
            if (root == null) return;
            state = r.Ok ? State.Ready : State.Offline;
            credits = r.Ok ? Json.Int(r.Body, "credits") : 0;
            closed = r.Ok && Iap.ServerFlag != null && !Json.Bool(r.Body, Iap.ServerFlag);
            Paint();
        }

        async void Buy()
        {
            if (busy || pick < 0) return;
            busy = true; error = null;
            Paint();
            // no price yet: ask the store again, then go straight on to its sheet
            if (Iap.Price == null && !await Iap.AskPrice())
            {
                busy = false;
                error = Lang.F("{0} is not selling the pack right now. You were not charged; try again later.", Lang.T(Iap.StoreName));
                if (root != null) Paint();
                return;
            }
            var r = await Iap.Buy();
            busy = false;
            if (r == BuyResult.Bought) { credits++; if (root != null) Use(); return; }
            error = r == BuyResult.Failed ? "The purchase did not go through. You were not charged."
                : r == BuyResult.NotRecorded ? "Paid, but the game server could not be reached. Your change is safe; it arrives as soon as there is a connection."
                : r == BuyResult.Pending ? "The purchase waits for approval. Your change arrives once it is approved." : null;
            if (root != null) Paint();
        }

        async void Use()
        {
            if (busy || pick < 0) return;
            busy = true; error = null;
            Paint();
            var civ = (Civ)pick;
            var r = await Net.Client.ChangeCivilization(Catalog.Get(civ).Key);
            busy = false;
            // same_civ: an earlier try went through and only its answer was lost
            if (r.Ok || r.Error == "same_civ")
            {
                CloudSync.TakeCivilization(civ);
                app.MatchPlayerCiv = civ;
                if (app.MatchAiCiv == civ) app.MatchAiCiv = civ == Civ.Roman ? Civ.Turkish : Civ.Roman;
                app.Toast(Lang.F("Your civilization is now {0}.", Lang.T(Catalog.Get(civ).Name)));
                pick = -1;
                if (root != null) Load();
                return;
            }
            error = r.Error == "no_credit" ? "There is no unused change." : r.Error == "finish_match_first" ? "Finish your online game first. Your change is not lost."
                : "It did not work. Your change is not lost; try again.";
            if (root != null) Paint();
        }

        async void CheckPurchases()
        {
            if (busy) return;
            busy = true; error = null;
            Paint();
            bool all = await Iap.Check();
            busy = false;
            if (root == null) return;
            app.Toast(Lang.T(all ? "Every purchase has arrived." : "A purchase is still waiting for a connection."));
            Load();
        }

        // ───────────────────────── painting ─────────────────────────

        void Paint()
        {
            Ui.Clear(root);
            var now = Store.Profile.Civ;
            var f = Win.Build(root, Lang.T("Shop"), Lang.T("Your civilization"), Lang.T("Shop"), () => app.Show(ScreenId.Menu), 1240);
            RectTransform c;
            float w, pad, y;
            if (Compact)
            {
                c = Win.BodyScroll(f, out _);
                pad = Win.PPad; w = Boot.PortraitW; y = -18;
            }
            else { c = f.Body; pad = 44; w = 1240; y = -26; }
            float inner = w - 2 * pad;

            y = Pack(c, pad, y, inner) - 16;
            y = Own(c, pad, y, inner) - 14;

            string nowText = Lang.F("Now: {0}", Lang.T(Catalog.Get(now).Name));
            y = Compact ? Win.PSection(c, Lang.T("New civilization"), y, nowText) : Win.SectionHead(c, null, Lang.T("New civilization"), nowText, y, pad);
            y = Civs(c, pad, y, inner, now);

            if (Iap.Supported)
            {
                var b = Ui.Button(c, "Check", Lang.T("Paid but nothing arrived? Check my purchases"), Ui.ButtonKind.Quiet, CheckPurchases, Compact ? L.Min : 17);
                b.GetComponent<RectTransform>().At(0, y - 4, inner, L.Touch, 0.5f, 1);
                b.interactable = !busy;
                y -= L.Touch + 8;
            }
            if (Compact) Win.EndScroll(c, y);

            if (Net.Client.Account == null) Win.Status(f, Lang.T("Playing as a guest"), Lang.T("An unused change moves to your account when you sign in."));
            else Win.Status(f, Lang.T("Linked to your account"), Lang.T("A change counts on every device you sign in on."));

            bool use = credits > 0 || !Iap.Supported;
            string label = busy ? Lang.T("Please wait…") : use ? Lang.T("Apply change") : Lang.F("Buy · {0}", Iap.Price ?? Iap.ListPrice);
            var acts = Win.Actions(f, (Lang.T("Back"), false, () => app.Show(BackTo)), (label, true, () =>
            {
                if (credits > 0)
                    app.Confirm(Lang.F("Change from {0} to {1}? This uses one change and cannot be undone.", Lang.T(Catalog.Get(now).Name), Lang.T(Catalog.Get((Civ)pick).Name)), Lang.T("Change"), Use);
                else Buy();
            }));
            acts[0].interactable = !busy;
            acts[1].interactable = !busy && pick >= 0 && state == State.Ready && (credits > 0 || Iap.Supported && !closed);
        }

        /// <summary>The pack: the four banners, its name and price, what it does.</summary>
        float Pack(RectTransform c, float x, float y, float w)
        {
            int small = Compact ? L.Min : 19;
            var card = Win.Panel(c, "Pack", x, y, w, 100);   // as high as its words, below
            const float bw = 58, bh = 94;
            for (int i = 0; i < 4; i++)
            {
                var b = Ui.Picture(card.transform, "Banner" + i, Theme.Banner(Catalog.Civs[i].Id));
                b.rectTransform.At(22 + i * (bw - 10), -20, bw, bh, 0, 1);
            }
            // a price only where the pack can be bought (Google Play allows no hint at another store)
            if (Iap.Supported)
            {
                var price = Ui.Label(card.transform, "Price", Iap.Price ?? Iap.ListPrice, Theme.Display, Compact ? 40 : 46, Win.GoldHi, TextAnchor.MiddleRight);
                price.rectTransform.At(-24, -28, 230, 56, 1, 1);
                var per = Ui.Label(card.transform, "Per", Lang.T("one change"), Theme.Name, small, Win.Text, TextAnchor.MiddleRight, FontStyle.Italic);
                per.rectTransform.At(-24, -82, 230, 28, 1, 1);
            }

            // under the banners on a phone, beside them on a wide window
            float tx = Compact ? 22 : 258, ty = Compact ? -128 : -20, tw = Compact ? w - 44 : w - 258 - 270;
            var name = Ui.Label(card.transform, "Name", Ui.Spaced(Lang.Upper(Lang.T("Civilization Change")), 1), Theme.Display, Compact ? 26 : 30, Win.Ivory, TextAnchor.MiddleLeft);
            name.rectTransform.At(tx, ty, tw, 40, 0, 1);
            ty = Flow(card.transform, "Note", Lang.T("Move your profile to another civilization and go on from where you are: nothing you have earned is lost."), tx, ty - 44, tw, small, Win.Ivory) - 4;
            int n = 0;
            foreach (var p in new[] { "One pack changes your civilization once.", "Your name, progress, achievements and rating stay.", "It only changes how things look; the rules are the same for everyone." })
            {
                var tick = Ui.Picture(card.transform, "Tick", Theme.Icon("check"));
                tick.color = Win.Gold;
                tick.rectTransform.At(tx, ty - 5, 17, 17, 0, 1);
                ty = Flow(card.transform, "Point" + n++, Lang.T(p), tx + 28, ty, tw - 28, small, Win.Text) + 1;
            }
            float h = Mathf.Max(20 + bh + 20, -ty + 14);
            card.At(x, y, w, h, 0, 1);
            return y - h;
        }

        /// <summary>A wrapped text whose height is its real number of lines; returns the y below it.</summary>
        static float Flow(Transform parent, string name, string text, float x, float y, float w, int size, Color color)
        {
            float below = Win.Para(parent, name, text, x, y, w, size, color);
            float line = size * TextFit.Line, h = parent.Find(name).GetComponent<Text>().preferredHeight;
            return Mathf.Max(below, y - Mathf.Max(1, Mathf.Round(h / line)) * line - 6);
        }

        /// <summary>One line: what the player has, or what stands in the way.</summary>
        float Own(RectTransform c, float x, float y, float w)
        {
            bool offline = state == State.Offline, noStore = Iap.Supported && (Iap.PriceFailed || closed) && credits == 0;
            string text = error != null ? Lang.T(error)
                : offline ? Lang.T("The shop needs a connection to the game server.")
                : state == State.Loading ? Lang.T("Checking your changes…")
                : credits > 0 ? Lang.F("Unused changes: {0}. Choose a civilization and apply it.", credits)
                : noStore ? Lang.F(closed ? "{0} is not selling the pack right now. You were not charged; try again later."
                    : "{0} is not selling the pack right now. Nothing was charged; choose your civilization and tap Buy to ask again.", Lang.T(Iap.StoreName))
                : Iap.Supported ? Lang.F("Choose a civilization, then buy. {0} takes the payment; the change is applied at once and cannot be undone.", Lang.T(Iap.StoreName))
                    + (Net.Client.Account == null ? " " + Lang.T("Do you have an account? Sign in before you buy: a change used as a guest stays with the guest profile.") : "")
                : Lang.T("The pack is not sold in this version. An unused change on your account can be used here.");
            var color = error != null || offline || noStore ? Theme.Danger : credits > 0 ? Win.GoldHi : Win.Text;
            y = Flow(c, "Own", text, x, y, w, Compact ? L.Min : 19, color);
            if (error == null && (offline || noStore))
            {
                Win.Plate(c, "Retry", Lang.T("Try again"), false, () => { state = State.Loading; Iap.LoadPrice(); Paint(); Load(); }, 16).GetComponent<RectTransform>().At(x, y - 4, 220, 54, 0, 1);
                y -= 64;
            }
            return y;
        }

        float Civs(RectTransform c, float x, float y, float inner, Civ now)
        {
            int cols = Compact ? 2 : 4;
            const float gap = 12;
            float cw = (inner - (cols - 1) * gap) / cols, ch = Compact ? 214 : 206, bh = ch - 86;
            for (int i = 0; i < 4; i++)
            {
                var cv = Catalog.Civs[i];
                int id = (int)cv.Id;
                bool mine = cv.Id == now, sel = id == pick;
                var b = Win.Choice(c, "Civ" + cv.Key, sel, () => { if (busy) return; pick = id; error = null; Paint(); });
                b.GetComponent<RectTransform>().At(x + (i % cols) * (cw + gap), y - (i / cols) * (ch + gap), cw, ch, 0, 1);
                var flag = Ui.Picture(b.transform, "Flag", Theme.Banner(cv.Id));
                flag.rectTransform.At(0, -10, bh * 0.66f, bh, 0.5f, 1);
                var nm = Ui.Label(b.transform, "Name", Lang.T(cv.Name), Theme.Display, 23, Win.Ivory, TextAnchor.MiddleCenter);
                nm.rectTransform.At(0, 36, cw - 16, 32, 0.5f, 0);
                var tg = Ui.Label(b.transform, "Tag", Lang.T(mine ? "Your civilization now" : cv.Tag), Theme.Name, L.Min, Win.Text, TextAnchor.MiddleCenter);
                tg.rectTransform.At(0, 8, cw - 16, 28, 0.5f, 0);
                if (sel) Win.Check(b.transform);
                if (mine) { b.interactable = false; b.gameObject.AddComponent<CanvasGroup>().alpha = 0.55f; }
            }
            int rows = 4 / cols;
            return y - rows * ch - (rows - 1) * gap - 12;
        }
    }
}
