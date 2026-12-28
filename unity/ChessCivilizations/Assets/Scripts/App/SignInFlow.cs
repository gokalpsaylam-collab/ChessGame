// Signing in with Google or Apple, shared by the first-run sign-in screen (WelcomeScreen) and the account
// screen: which providers can be used, the provider's page (iPhone and iPad: a sheet over the game,
// SignInSheet; elsewhere the system browser), and asking the server how it went until it ends. Also the two
// provider plates and the box shown meanwhile.
using System;
using System.Threading.Tasks;
using ChessCiv.Core;
using UnityEngine;
using UnityEngine.UI;

namespace ChessCiv.App
{
    public sealed class SignInFlow
    {
        readonly NetClient net;
        /// <summary>The sign-in ended: an error, "account_created" / "signed_in", or, connecting a second provider, "linked" /
        /// "other_account" (AttemptId joins the two).</summary>
        readonly Action<ApiResult, string> ended;

        /// <summary>A sign-in under way on the provider's page, asked about every 2 s until it ends (10 minutes at most).</summary>
        SignInStart start;
        float until, nextPoll;
        bool polling, closed;
        /// <summary>The player closed the sheet: the server is asked once more (the page may have been done), then it is over.</summary>
        bool sheetClosed;

        /// <summary>Which providers the server offers (null: not known yet).</summary>
        public SignInAvailability Providers { get; private set; }
        public bool Pending => start != null;
        public string Provider { get; private set; }
        /// <summary>The attempt that ended last.</summary>
        public string AttemptId { get; private set; }

        public SignInFlow(NetClient net, Action<ApiResult, string> ended)
        {
            this.net = net;
            this.ended = ended;
            // back from the browser by the sign-in page's link: ask at once
            Application.deepLinkActivated += OnDeepLink;
        }

        public void Close()
        {
            closed = true;
            Cancel();
            Application.deepLinkActivated -= OnDeepLink;
        }

        void OnDeepLink(string url) { if (start != null) nextPoll = 0; }

        public void Cancel()
        {
            if (start != null) SignInSheet.Close();
            start = null;
        }

        public void Forget() => Providers = null;

        public async Task Load()
        {
            Providers = null;
            var p = await net.Providers();
            if (!closed) Providers = p;
        }

        /// <summary>Opens the provider's page; Tick then asks the server how it went.
        /// `link`: connects the provider to the account signed in to.</summary>
        public async Task<ApiResult> Start(string provider, bool link = false)
        {
            var (r, s) = await net.StartSignIn(provider, Lang.Tr ? "tr" : "en", link, SignInSheet.Supported);
            if (!r.Ok || s == null) return r.Ok ? ApiResult.Fail("generic") : r;
            if (closed) return r;
            start = s; Provider = provider; sheetClosed = false;
            until = Time.realtimeSinceStartup + 600; nextPoll = Time.realtimeSinceStartup + 2;
            if (SignInSheet.Supported) SignInSheet.Open(s.Url, how => SheetEnded(s, how));
            else Application.OpenURL(s.Url);
            return r;
        }

        void SheetEnded(SignInStart which, SignInSheet.End how)
        {
            if (start != which) return;
            if (how == SignInSheet.End.Failed) { Application.OpenURL(which.Url); return; }
            sheetClosed = how == SignInSheet.End.Closed;
            nextPoll = 0;
        }

        public void Tick()
        {
            if (start != null && !polling && Time.realtimeSinceStartup >= nextPoll) Poll();
        }

        async void Poll()
        {
            var p = start;
            bool last = sheetClosed;
            polling = true;
            var (r, state) = await net.PollSignIn(p.Id);
            polling = false;
            // the sheet closed while this answer was on its way: ask again at once
            nextPoll = sheetClosed && !last ? 0 : Time.realtimeSinceStartup + 2;
            if (start != p) return;
            bool late = Time.realtimeSinceStartup > until;
            if (!r.Ok && (r.Error == "network" || r.Error == "server"))
            {
                if (!late) return;
                r = ApiResult.Fail("expired");
            }
            else if (r.Ok && state == "pending")
            {
                if (!late && !last) return;
                r = ApiResult.Fail(last ? "cancelled" : "expired");
            }
            Cancel();
            AttemptId = p.Id;
            ended(r, state);
        }

        // ───────────────────────── drawing ─────────────────────────

        public static string NameOf(string p) => p == "apple" ? "Apple" : "Google";

        /// <summary>Why a provider cannot be used right now (null: both can).</summary>
        public string Status()
        {
            if (Providers == null) return Lang.T("Loading…");
            if (Providers.Error != null) return AccountScreen.ErrorText(ApiResult.Fail(Providers.Error));
            if (!Providers.Apple && !Providers.Google) return Lang.T("Signing in is not available on this server right now.");
            if (!Providers.Apple) return Lang.T("Apple sign-in is temporarily unavailable.");
            if (!Providers.Google) return Lang.T("Google sign-in is temporarily unavailable.");
            return null;
        }

        /// <summary>"Continue with Google" / "Continue with Apple" on the theme's stone plate. The providers' marks stay
        /// as they are (Google's G on white, Apple's logo white on black), each in a gold-ringed medallion on the left.</summary>
        public Button Plate(Transform parent, string provider, float x, float y, float w, float h, int size, bool enabled, Action<string> pick)
        {
            bool g = provider == "google";
            var b = Win.Plate(parent, "Sso-" + provider, Lang.T(g ? "Continue with Google" : "Continue with Apple"), false, () => pick(provider), Mathf.RoundToInt(size * 0.75f));
            b.GetComponent<RectTransform>().At(x, y, w, h, 0, 1);
            b.interactable = enabled && Providers?.CanUse(provider) == true;
            Medallion(b, h, g ? Color.white : Color.black, Theme.Art("Ui/brand-" + provider), Color.white, 0.22f);
            return b;
        }

        /// <summary>A gold-ringed round mark on a plate's left; the label is centred in the room right of it, on one line.</summary>
        public static void Medallion(Button b, float h, Color face, Sprite mark, Color ink, float inset)
        {
            float d = Mathf.Round(h * 0.6f), left = 16;
            var ring = Ui.Image(b.transform, "Ring", Theme.Hex("#8a6a3a"), Theme.Circle);
            ring.rectTransform.At(left, 0, d + 4, d + 4, 0, 0.5f);
            ring.raycastTarget = false;
            var disc = Ui.Image(ring.transform, "Disc", face, Theme.Circle);
            disc.rectTransform.Fill(2, 2, 2, 2);
            disc.raycastTarget = false;
            var logo = Ui.Image(disc.transform, "Logo", ink, mark);
            logo.preserveAspect = true;
            logo.raycastTarget = false;
            logo.rectTransform.Fill(d * inset, d * inset, d * inset, d * inset);
            var t = b.transform.Find("Label").GetComponent<Text>();
            float pad = left + d + 4 + 10;
            t.rectTransform.Fill(pad, 0, pad, 0);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.resizeTextForBestFit = true;
            t.resizeTextMaxSize = t.fontSize;
            t.resizeTextMinSize = Mathf.Max(10, t.fontSize - 5);
        }

        /// <summary>While the provider's page is open: what to do, and Cancel.</summary>
        public void WaitBox(Transform parent, float x, float y, float w, float h, int size, Action cancelled)
        {
            var box = Ui.Image(parent, "Wait", Theme.Hex("#0a0705", 0.45f), Theme.Rounded);
            box.rectTransform.At(x, y, w, h, 0, 1);
            var t = Ui.Label(box.transform, "Text", Lang.F(SignInSheet.Supported ? "Finish signing in on the {0} page." : "Finish signing in on the {0} page in your browser, then come back here.", NameOf(Provider)), Theme.Name, size, Win.Ivory, TextAnchor.MiddleCenter);
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.rectTransform.At(0, -14, w - 40, h - 80, 0.5f, 1);
            var b = Win.Plate(box.transform, "Cancel", Lang.T("Cancel"), false, () => { Cancel(); cancelled(); }, 15);
            b.GetComponent<RectTransform>().At(0, 14, 220, 50, 0.5f, 0);
        }
    }
}
