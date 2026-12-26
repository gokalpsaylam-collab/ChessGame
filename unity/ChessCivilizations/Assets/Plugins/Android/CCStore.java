// The Google Play side of the shop (App/Iap.cs), with the Play Billing Library (Editor/BuildAndroid.cs adds it to the
// build): the pack's price in the player's currency, buying it, and purchases that were paid but not yet recorded by
// the game server (they come back until they are consumed). Tells the same events as Plugins/iOS/CCStore.swift.
// Nothing is kept, logged or sent anywhere from here.
package com.chesscivilizations.store;

import android.app.Activity;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingClient.ProductType;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public final class CCStore {
    public interface Listener {
        void tell(int kind, String a, String b);
    }

    private static final int PRICE = 0, NO_PRICE = 1, BOUGHT = 2, CANCELLED = 3, PENDING = 4, FAILED = 5, CHECKED = 6;

    private final Activity activity;
    private final Listener listener;
    private final BillingClient client;
    private ProductDetails product;
    private boolean connecting;
    /** What waits for the connection: {when connected, when there is none}. */
    private final List<Runnable[]> queue = new ArrayList<>();

    public CCStore(Activity activity, Listener listener) {
        this.activity = activity;
        this.listener = listener;
        client = BillingClient.newBuilder(activity)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection()
            .setListener(this::updated)
            .build();
        check();
    }

    /** Everything below runs on Android's main thread. */
    private void connected(Runnable yes, Runnable no) {
        activity.runOnUiThread(() -> {
            if (client.isReady()) { yes.run(); return; }
            queue.add(new Runnable[] { yes, no });
            if (connecting) return;
            connecting = true;
            client.startConnection(new BillingClientStateListener() {
                @Override public void onBillingSetupFinished(BillingResult r) { release(r.getResponseCode() == BillingResponseCode.OK); }
                @Override public void onBillingServiceDisconnected() { release(false); }
            });
        });
    }

    private void release(boolean ok) {
        activity.runOnUiThread(() -> {
            connecting = false;
            List<Runnable[]> now = new ArrayList<>(queue);
            queue.clear();
            for (Runnable[] r : now) r[ok ? 0 : 1].run();
        });
    }

    public void load(String id) {
        QueryProductDetailsParams.Product p = QueryProductDetailsParams.Product.newBuilder().setProductId(id).setProductType(ProductType.INAPP).build();
        connected(() -> client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(Collections.singletonList(p)).build(), (r, found) -> {
            for (ProductDetails d : found.getProductDetailsList()) {
                ProductDetails.OneTimePurchaseOfferDetails offer = offer(d);
                if (offer == null) continue;
                product = d;
                listener.tell(PRICE, offer.getFormattedPrice(), "");
                return;
            }
            listener.tell(NO_PRICE, "", "");
        }), () -> listener.tell(NO_PRICE, "", ""));
    }

    private static ProductDetails.OneTimePurchaseOfferDetails offer(ProductDetails d) {
        List<ProductDetails.OneTimePurchaseOfferDetails> all = d.getOneTimePurchaseOfferDetailsList();
        return all != null && !all.isEmpty() ? all.get(0) : d.getOneTimePurchaseOfferDetails();
    }

    public void buy() {
        connected(() -> {
            if (product == null) { listener.tell(FAILED, "", ""); return; }
            BillingFlowParams.ProductDetailsParams.Builder p = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product);
            ProductDetails.OneTimePurchaseOfferDetails offer = offer(product);
            if (offer != null && offer.getOfferToken() != null) p.setOfferToken(offer.getOfferToken());
            BillingResult r = client.launchBillingFlow(activity, BillingFlowParams.newBuilder().setProductDetailsParamsList(Collections.singletonList(p.build())).build());
            // once the sheet is open, updated() tells how it ended
            if (r.getResponseCode() != BillingResponseCode.OK) ended(r.getResponseCode());
        }, () -> listener.tell(FAILED, "", ""));
    }

    private void updated(BillingResult r, List<Purchase> purchases) {
        if (r.getResponseCode() != BillingResponseCode.OK || purchases == null) { ended(r.getResponseCode()); return; }
        for (Purchase p : purchases) {
            if (p.getPurchaseState() == Purchase.PurchaseState.PENDING) listener.tell(PENDING, "", "");
            else give(p);
        }
    }

    private void ended(int code) {
        if (code == BillingResponseCode.USER_CANCELED) listener.tell(CANCELLED, "", "");
        // paid earlier and not consumed: that purchase is the one to use
        else if (code == BillingResponseCode.ITEM_ALREADY_OWNED) waiting(any -> { if (!any) listener.tell(FAILED, "", ""); });
        else listener.tell(FAILED, "", "");
    }

    /** A paid purchase in the form Google signed; the server checks the signature. */
    private boolean give(Purchase p) {
        if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED) return false;
        listener.tell(BOUGHT, p.getPurchaseToken(), p.getSignature() + "\n" + p.getOriginalJson());
        return true;
    }

    private interface Done { void done(boolean any); }

    private void waiting(Done then) {
        connected(() -> client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(ProductType.INAPP).build(), (r, purchases) -> {
            boolean any = false;
            for (Purchase p : purchases) any |= give(p);
            then.done(any);
        }), () -> then.done(false));
    }

    public void check() {
        waiting(any -> listener.tell(CHECKED, "", ""));
    }

    /** The server has recorded it: consumed, so that the pack can be bought again. If this is lost it comes back and the server knows it. */
    public void finish(String token) {
        connected(() -> client.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(token).build(), (r, t) -> { }), () -> { });
    }
}
