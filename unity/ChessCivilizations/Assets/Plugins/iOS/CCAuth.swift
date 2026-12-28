// The provider's sign-in page (Google, Apple) in Apple's own sheet over the game (App/SignInSheet.cs), instead of sending
// the player out to Safari. The system shows the page: the game cannot read what is typed there. The sheet closes by itself
// when the page goes to the game's link (chesscivilizations://signin); how the sign-in went, the game asks its server.
import AuthenticationServices
import Foundation
import UIKit

// what happened (0 the page came back to the game, 1 the player closed the sheet, 2 it could not be shown)
public typealias CCAuthCallback = @convention(c) (Int32) -> Void

private enum CCAuthEvent: Int32 { case returned = 0, closed, failed }

@MainActor
private final class CCAuth: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = CCAuth()
    private var session: ASWebAuthenticationSession?
    /// Counts the sheets: a word from one that was closed by the game is not passed on.
    private var turn = 0

    func open(_ address: String, _ scheme: String, _ callback: @escaping CCAuthCallback) {
        close()
        guard let url = URL(string: address) else { return callback(CCAuthEvent.failed.rawValue) }
        let mine = turn
        let sheet = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { link, error in
            let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
            let event: CCAuthEvent = link != nil ? .returned : cancelled ? .closed : .failed
            Task { @MainActor in CCAuth.shared.ended(mine, event, callback) }
        }
        sheet.presentationContextProvider = self
        session = sheet
        if !sheet.start() { ended(mine, .failed, callback) }
    }

    func close() {
        turn += 1
        session?.cancel()
        session = nil
    }

    private func ended(_ which: Int, _ event: CCAuthEvent, _ callback: CCAuthCallback) {
        guard which == turn, session != nil else { return }
        session = nil
        callback(event.rawValue)
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
        return windows.first { $0.isKeyWindow } ?? windows.first ?? ASPresentationAnchor()
    }
}

@_cdecl("CC_AuthOpen")
public func CC_AuthOpen(_ url: UnsafePointer<CChar>, _ scheme: UnsafePointer<CChar>, _ callback: @escaping CCAuthCallback) {
    let address = String(cString: url), back = String(cString: scheme)
    Task { @MainActor in CCAuth.shared.open(address, back, callback) }
}

@_cdecl("CC_AuthClose")
public func CC_AuthClose() {
    Task { @MainActor in CCAuth.shared.close() }
}
