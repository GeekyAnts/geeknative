import Foundation

/// Host plugin for `geeknative_video`. One `invoke` entry, same JSON envelope as the other packages.
public enum VideoPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await VideoSession.shared.handle(method: method, payloadJson: payloadJson)
    }
}
