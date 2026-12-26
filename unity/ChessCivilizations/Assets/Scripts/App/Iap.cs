// The purchase of the shop's pack in the App Store and in Google Play (ShopScreen.cs; the native sides:
// Plugins/iOS/CCStore.swift and Plugins/Android/CCStore.java, which tell the same events).
//
//   buy → the store's sheet → the signed purchase → the game server records it (/api/shop/redeem) → finished at the store
//
// A purchase is finished (Google: consumed) only after the server has it: until then the store gives it again at every
// start, so a lost connection or a closed game never loses a paid change. Elsewhere nothing can be bought here.
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using ChessCiv.Core;

namespace ChessCiv.App
{
    public enum BuyResult { Bought, Cancelled, Pending, Failed, NotRecorded }

    public static class Iap
    {
        /// <summary>The consumable in App Store Connect and in Play Console (server/shop.ts: CIV_CHANGE).</summary>
        public const string CivChange = "com.chesscivilizations.game.civchange";
        /// <summary>Shown where the store's own price is not known.</summary>
        public const string ListPrice = "$2.99";

#if (UNITY_IOS || UNITY_ANDROID) && !UNITY_EDITOR
        public static bool Supported { get; private set; } = true;
#else
        public static bool Supported { get; private set; } = false;
#endif
#if UNITY_ANDROID
        /// <summary>The store's name in the texts (a key of Core/Strings.cs).</summary>
        public const string StoreName = "Google Play";
        /// <summary>GET /api/shop says so under this name when the server can check the store's purchases.</summary>
        public const string ServerFlag = "google";
#else
        public const string StoreName = "The App Store";
        public const string ServerFlag = null;   // Apple's purchases can always be checked
#endif
        /// <summary>The price in the player's currency, once the store answered.</summary>
        public static string Price { get; private set; }
        public static bool PriceFailed { get; private set; }
        /// <summary>The price came, or a purchase was recorded (also one from an earlier start).</summary>
        public static event Action Changed;

        /// <summary>Paid purchases the server has not recorded yet: transaction id (Google: purchase token) → its signed form.</summary>
        static readonly Dictionary<string, string> waiting = new Dictionary<string, string>();
        static TaskCompletionSource<BuyResult> buying;
        static TaskCompletionSource<bool> checking;
        static bool started, delivering;

        /// <summary>From the menu on (a player with a profile): the price, and purchases left from an earlier start.</summary>
        public static void Start()
        {
            if (!Supported || !Net.Configured) return;
            if (started) { if (waiting.Count > 0) _ = Deliver(); return; }
            started = true;
            NativeStart();
            LoadPrice();
        }

        public static void LoadPrice()
        {
            if (!Supported || Price != null) return;
            PriceFailed = false;
            NativeLoad(CivChange);
        }

        static TaskCompletionSource<bool> asking;

        /// <summary>Asks the store for the price once more; false: it gave none (or no answer within 15 seconds).</summary>
        public static async Task<bool> AskPrice()
        {
            if (Price != null) return true;
            if (!Supported) return false;
            asking ??= new TaskCompletionSource<bool>();
            var t = asking.Task;
            LoadPrice();
            await Task.WhenAny(t, Task.Delay(15000));
            asking = null;
            return Price != null;
        }

        /// <summary>The store's purchase sheet; Bought: the server has recorded the change.</summary>
        public static Task<BuyResult> Buy()
        {
            if (!Supported || Price == null) return Task.FromResult(BuyResult.Failed);
            if (buying != null) return buying.Task;
            buying = new TaskCompletionSource<BuyResult>();
            var t = buying.Task;
            NativeBuy();
            return t;
        }

        /// <summary>Asks the store for purchases that did not reach the server yet and sends them; false: some still wait.</summary>
        public static async Task<bool> Check()
        {
            if (!Supported) return true;
            if (checking == null) { checking = new TaskCompletionSource<bool>(); NativeCheck(); }
            await checking.Task;
            await Deliver();
            return waiting.Count == 0;
        }

        /// <summary>Sends the waiting purchases to the server; each is finished at the store once it is recorded.</summary>
        static async Task Deliver()
        {
            while (delivering) await Task.Delay(100);
            delivering = true;
            try
            {
                foreach (var kv in new List<KeyValuePair<string, string>>(waiting))
                {
                    var r = await Redeem(kv.Value);
                    // a refunded purchase gives nothing and is over as well; anything else is tried again later
                    if (!r.Ok && r.Error != "purchase_refunded") continue;
                    waiting.Remove(kv.Key);
                    NativeFinish(kv.Key);
                    if (r.Ok) Changed?.Invoke();
                }
            }
            finally { delivering = false; }
        }

        static Task<ApiResult> Redeem(string signed)
        {
#if UNITY_ANDROID
            // CCStore.java: Google's signature, a line break, the purchase as it was signed
            int cut = signed.IndexOf('\n');
            return Net.Client.RedeemGoogle(signed.Substring(cut + 1), signed.Substring(0, cut));
#else
            return Net.Client.Redeem(signed);
#endif
        }

        /// <summary>What the native side tells (on the main thread).</summary>
        static async void OnNative(int kind, string a, string b)
        {
            switch (kind)
            {
                case 0: Price = a; PriceFailed = false; asking?.TrySetResult(true); Changed?.Invoke(); break;
                case 1: PriceFailed = true; asking?.TrySetResult(false); Changed?.Invoke(); break;
                case 2:
                    waiting[a] = b;
                    await Deliver();
                    EndBuy(waiting.ContainsKey(a) ? BuyResult.NotRecorded : BuyResult.Bought);
                    break;
                case 3: EndBuy(BuyResult.Cancelled); break;
                case 4: EndBuy(BuyResult.Pending); break;
                case 5: EndBuy(BuyResult.Failed); break;
                case 6: { var c = checking; checking = null; c?.TrySetResult(true); break; }
            }
        }

        static void EndBuy(BuyResult r)
        {
            var b = buying;
            buying = null;
            b?.TrySetResult(r);
        }

#if UNITY_IOS && !UNITY_EDITOR
        delegate void Callback(int kind, IntPtr a, IntPtr b);
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern void CC_StoreStart(Callback cb);
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern void CC_StoreLoad(string product);
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern void CC_StoreBuy();
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern void CC_StoreCheck();
        [System.Runtime.InteropServices.DllImport("__Internal")] static extern void CC_StoreFinish(string transaction);

        static System.Threading.SynchronizationContext main;
        static readonly Callback keep = Told;   // the native side holds the pointer for good

        [AOT.MonoPInvokeCallback(typeof(Callback))]
        static void Told(int kind, IntPtr a, IntPtr b)
        {
            // the texts are only valid during the call
            string sa = System.Runtime.InteropServices.Marshal.PtrToStringUTF8(a), sb = System.Runtime.InteropServices.Marshal.PtrToStringUTF8(b);
            main.Post(_ => OnNative(kind, sa, sb), null);
        }

        static void NativeStart() { main = System.Threading.SynchronizationContext.Current; CC_StoreStart(keep); }
        static void NativeLoad(string id) => CC_StoreLoad(id);
        static void NativeBuy() => CC_StoreBuy();
        static void NativeCheck() => CC_StoreCheck();
        static void NativeFinish(string id) => CC_StoreFinish(id);
#elif UNITY_ANDROID && !UNITY_EDITOR
        static System.Threading.SynchronizationContext main;
        static UnityEngine.AndroidJavaObject store;

        class Listener : UnityEngine.AndroidJavaProxy
        {
            public Listener() : base("com.chesscivilizations.store.CCStore$Listener") { }
            // called on Android's threads
            [UnityEngine.Scripting.Preserve] public void tell(int kind, string a, string b) => main.Post(_ => OnNative(kind, a, b), null);
        }

        static void NativeStart()
        {
            main = System.Threading.SynchronizationContext.Current;
            try
            {
                using var player = new UnityEngine.AndroidJavaClass("com.unity3d.player.UnityPlayer");
                using var activity = player.GetStatic<UnityEngine.AndroidJavaObject>("currentActivity");
                store = new UnityEngine.AndroidJavaObject("com.chesscivilizations.store.CCStore", activity, new Listener());
            }
            catch (Exception e) { UnityEngine.Debug.LogWarning("No Google Play Billing: " + e.Message); }
        }
        static void NativeLoad(string id) { if (store != null) store.Call("load", id); else OnNative(1, "", ""); }
        static void NativeBuy() { if (store != null) store.Call("buy"); else OnNative(5, "", ""); }
        static void NativeCheck() { if (store != null) store.Call("check"); else OnNative(6, "", ""); }
        static void NativeFinish(string id) => store?.Call("finish", id);
#else
        static void NativeStart() { }
        static void NativeLoad(string id) { }
        static void NativeBuy() => OnNative(5, "", "");
        static void NativeCheck() => OnNative(6, "", "");
        static void NativeFinish(string id) { }
#endif
    }
}
