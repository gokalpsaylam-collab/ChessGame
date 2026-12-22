// The App Store side of the shop (App/Iap.cs), with StoreKit 2: the pack's price in the player's currency, buying it,
// and purchases that were paid but not yet recorded by the game server (they come back until they are finished).
// Nothing but Apple's own framework: no receipts are kept, nothing is logged or sent anywhere from here.
import Foundation
import StoreKit

// what happened (0 price, 1 no price, 2 bought, 3 cancelled, 4 waiting for approval, 5 failed, 6 all waiting purchases given)
public typealias CCStoreCallback = @convention(c) (Int32, UnsafePointer<CChar>?, UnsafePointer<CChar>?) -> Void

private enum CCStoreEvent: Int32 { case price = 0, noPrice, bought, cancelled, pending, failed, checked }

@available(iOS 15.0, *)
@MainActor
private final class CCStore {
    static let shared = CCStore()
    var callback: CCStoreCallback?
    private var product: Product?
    private var updates: Task<Void, Never>?

    func tell(_ event: CCStoreEvent, _ a: String = "", _ b: String = "") {
        a.withCString { pa in b.withCString { pb in callback?(event.rawValue, pa, pb) } }
    }

    /// A purchase Apple vouches for goes to the game with its signed form; the server checks the signature again.
    private func give(_ result: VerificationResult<Transaction>) {
        guard case .verified(let transaction) = result, transaction.revocationDate == nil else { return }
        tell(.bought, String(transaction.id), result.jwsRepresentation)
    }

    func start(_ callback: @escaping CCStoreCallback) {
        self.callback = callback
        guard updates == nil else { return }
        // approved later (Ask to Buy) or bought outside the game's own sheet
        updates = Task { @MainActor in
            for await result in Transaction.updates { self.give(result) }
        }
        check()
    }

    func check() {
        Task { @MainActor in
            for await result in Transaction.unfinished { self.give(result) }
            self.tell(.checked)
        }
    }

    func load(_ id: String) {
        Task { @MainActor in
            if let found = try? await Product.products(for: [id]).first {
                self.product = found
                self.tell(.price, found.displayPrice)
            } else {
                self.tell(.noPrice)
            }
        }
    }

    func buy() {
        guard let product = product else { return tell(.failed) }
        Task { @MainActor in
            do {
                switch try await product.purchase() {
                case .success(let result):
                    if case .verified = result { self.give(result) } else { self.tell(.failed) }
                case .userCancelled: self.tell(.cancelled)
                case .pending: self.tell(.pending)
                @unknown default: self.tell(.failed)
                }
            } catch {
                self.tell(.failed)
            }
        }
    }

    func finish(_ id: String) {
        Task { @MainActor in
            for await result in Transaction.unfinished {
                if case .verified(let transaction) = result, String(transaction.id) == id { await transaction.finish() }
            }
        }
    }
}

private func onMain(_ work: @escaping @MainActor () -> Void) {
    Task { @MainActor in work() }
}

@_cdecl("CC_StoreStart")
public func CC_StoreStart(_ callback: @escaping CCStoreCallback) {
    if #available(iOS 15.0, *) { onMain { CCStore.shared.start(callback) } }
}

@_cdecl("CC_StoreLoad")
public func CC_StoreLoad(_ product: UnsafePointer<CChar>) {
    let id = String(cString: product)
    if #available(iOS 15.0, *) { onMain { CCStore.shared.load(id) } }
}

@_cdecl("CC_StoreBuy")
public func CC_StoreBuy() {
    if #available(iOS 15.0, *) { onMain { CCStore.shared.buy() } }
}

@_cdecl("CC_StoreCheck")
public func CC_StoreCheck() {
    if #available(iOS 15.0, *) { onMain { CCStore.shared.check() } }
}

@_cdecl("CC_StoreFinish")
public func CC_StoreFinish(_ transaction: UnsafePointer<CChar>) {
    let id = String(cString: transaction)
    if #available(iOS 15.0, *) { onMain { CCStore.shared.finish(id) } }
}
