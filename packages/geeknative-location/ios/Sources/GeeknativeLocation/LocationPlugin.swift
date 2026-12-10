import Foundation

/// Host plugin for `geeknative_location`. Returns the same JSON envelope as a native module.
public enum LocationPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        _ = payloadJson
        let escaped = method
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "\"", with: "\\\"")
        return #"{"ok":false,"code":"unimplemented","message":"location method '\#(escaped)' is not implemented on iOS"}"#
    }
}
