import Foundation

/// Host plugin for `geeknative_analytics`. One `invoke` entry, same JSON envelope as a native module.
/// Calls fan out to every provider passed to `use`.
public enum AnalyticsPlugin: Sendable {
    /// Adds a provider. A later platform implements `AnalyticsProvider` and is registered once.
    public static func use(_ provider: any AnalyticsProvider) {
        state.lock.lock()
        state.providers.append(provider)
        state.lock.unlock()
    }

    /// Registers Google Analytics when the default Firebase app is already configured.
    public static func useGoogleAnalytics() {
        guard let provider = GoogleAnalyticsProvider.install() else { return }
        use(provider)
    }

    /// Reads the provider list and collection flag. `NSLock` is unavailable directly inside `async`.
    private static func snapshot() -> (providers: [any AnalyticsProvider], enabled: Bool) {
        state.lock.lock()
        defer { state.lock.unlock() }
        return (state.providers, state.collectionEnabled)
    }

    /// Drops registered providers. Tests use this between cases.
    static func resetProviders() {
        state.lock.lock()
        state.providers.removeAll()
        state.collectionEnabled = true
        state.lock.unlock()
    }

    public static func invoke(method: String, payloadJson: String) async -> String {
        let parsed: Parsed
        switch parse(method: method, payloadJson: payloadJson) {
        case .failure(let message):
            return message
        case .success(let value):
            parsed = value
        }
        let (providers, enabled) = snapshot()
        if providers.isEmpty {
            return envelope(error: "not_configured", message: "No analytics provider is registered")
        }
        if !enabled && eventMethods.contains(method) {
            return envelopeOk()
        }
        for provider in providers {
            deliver(provider, method: method, parsed: parsed)
        }
        return envelopeOk()
    }
}

private let eventMethods: Set<String> = ["track", "screen", "identify", "set_user_property"]
private let nameMessage = "name must be 1 to 40 characters, start with a letter, and contain only letters, digits, and underscores"

private final class PluginState: @unchecked Sendable {
    let lock = NSLock()
    var providers: [any AnalyticsProvider] = []
    var collectionEnabled = true
}

private let state = PluginState()

private enum Parsed {
    case event(name: String, params: [String: AnalyticsValue])
    case identify(String?)
    case property(name: String, value: AnalyticsValue)
    case reset
    case collection(Bool)
}

private func deliver(_ provider: any AnalyticsProvider, method: String, parsed: Parsed) {
    switch parsed {
    case .event(let name, let params):
        if method == "screen" {
            provider.screen(name: name, params: params)
        } else {
            provider.track(name: name, params: params)
        }
    case .identify(let userId):
        provider.identify(userId: userId)
    case .property(let name, let value):
        provider.setUserProperty(name: name, value: value)
    case .reset:
        provider.reset()
    case .collection(let enabled):
        state.lock.lock()
        state.collectionEnabled = enabled
        state.lock.unlock()
        provider.setCollectionEnabled(enabled)
    }
}

/// Swift's `Result` requires the failure type to conform to `Error`. These failures are already JSON envelopes.
private enum ParseResult<Value> {
    case success(Value)
    case failure(String)
}

private func parse(method: String, payloadJson: String) -> ParseResult<Parsed> {
    guard let data = payloadJson.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else {
        return .failure(envelope(error: "invalid_payload", message: "Analytics payload is not JSON"))
    }
    switch method {
    case "track", "screen":
        guard let name = object["name"] as? String, validName(name) else {
            return .failure(envelope(error: "invalid_payload", message: nameMessage))
        }
        switch parseParams(object["params"]) {
        case .failure(let message):
            return .failure(message)
        case .success(let params):
            return .success(.event(name: name, params: params))
        }
    case "identify":
        guard object.keys.contains("user_id") else {
            return .failure(envelope(error: "invalid_payload", message: "user id must be a string or null"))
        }
        if object["user_id"] is NSNull {
            return .success(.identify(nil))
        }
        guard let userId = object["user_id"] as? String, !userId.isEmpty, userId.count <= 100 else {
            return .failure(envelope(error: "invalid_payload", message: "user id must be 1 to 100 characters"))
        }
        return .success(.identify(userId))
    case "set_user_property":
        guard let name = object["name"] as? String, validName(name) else {
            return .failure(envelope(error: "invalid_payload", message: nameMessage))
        }
        guard let value = object["value"], let parsed = analyticsValue(value) else {
            return .failure(envelope(error: "invalid_payload", message: "param values must be a string, number, or bool"))
        }
        if case .string(let text) = parsed, text.count > 100 {
            return .failure(envelope(error: "invalid_payload", message: "string values must be at most 100 characters"))
        }
        return .success(.property(name: name, value: parsed))
    case "reset":
        return .success(.reset)
    case "set_collection_enabled":
        guard let enabled = object["enabled"] as? Bool else {
            return .failure(envelope(error: "invalid_payload", message: "enabled must be a bool"))
        }
        return .success(.collection(enabled))
    default:
        return .failure(envelope(error: "method_not_found", message: "Unknown analytics method '\(method)'"))
    }
}

private func parseParams(_ raw: Any?) -> ParseResult<[String: AnalyticsValue]> {
    if raw == nil || raw is NSNull {
        return .success([:])
    }
    guard let object = raw as? [String: Any] else {
        return .failure(envelope(error: "invalid_payload", message: "params must be an object"))
    }
    if object.count > 25 {
        return .failure(envelope(error: "invalid_payload", message: "at most 25 params"))
    }
    var params: [String: AnalyticsValue] = [:]
    for (key, value) in object {
        guard validName(key) else {
            return .failure(envelope(error: "invalid_payload", message: nameMessage))
        }
        guard let parsed = analyticsValue(value) else {
            return .failure(envelope(error: "invalid_payload", message: "param values must be a string, number, or bool"))
        }
        if case .string(let text) = parsed, text.count > 100 {
            return .failure(envelope(error: "invalid_payload", message: "string values must be at most 100 characters"))
        }
        params[key] = parsed
    }
    return .success(params)
}

private func analyticsValue(_ value: Any) -> AnalyticsValue? {
    if value is NSNull { return nil }
    if let text = value as? String { return .string(text) }
    if let number = value as? NSNumber {
        if CFGetTypeID(number) == CFBooleanGetTypeID() {
            return .bool(number.boolValue)
        }
        let numeric = number.doubleValue
        if numeric.isFinite {
            return .number(numeric)
        }
        return nil
    }
    return nil
}

private func validName(_ name: String) -> Bool {
    name.range(of: #"^[A-Za-z][A-Za-z0-9_]{0,39}$"#, options: .regularExpression) != nil
}

private func envelopeOk() -> String {
    #"{"ok":true,"data":null}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode analytics error"}"#
}
