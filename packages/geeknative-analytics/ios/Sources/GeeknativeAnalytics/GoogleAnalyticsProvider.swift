import FirebaseAnalytics
import FirebaseCore
import Foundation

protocol GoogleAnalyticsClient: Sendable {
    func logEvent(name: String, params: [String: AnalyticsValue])
    func setUserId(_ userId: String?)
    func setUserProperty(name: String, value: AnalyticsValue)
    func reset()
    func setCollectionEnabled(_ enabled: Bool)
}

/// Google Analytics 4. `screen` is sent as `screen_view` with `screen_name`.
public struct GoogleAnalyticsProvider: AnalyticsProvider {
    let client: any GoogleAnalyticsClient

    init(client: any GoogleAnalyticsClient) {
        self.client = client
    }

    /// A provider when the default Firebase app is configured, otherwise nil.
    public static func install() -> GoogleAnalyticsProvider? {
        guard FirebaseApp.app() != nil else { return nil }
        return GoogleAnalyticsProvider(client: FirebaseGoogleAnalyticsClient())
    }

    public func track(name: String, params: [String: AnalyticsValue]) {
        client.logEvent(name: name, params: params)
    }

    public func screen(name: String, params: [String: AnalyticsValue]) {
        var next = params
        next["screen_name"] = .string(name)
        client.logEvent(name: "screen_view", params: next)
    }

    public func identify(userId: String?) {
        client.setUserId(userId)
    }

    public func setUserProperty(name: String, value: AnalyticsValue) {
        client.setUserProperty(name: name, value: value)
    }

    public func reset() {
        client.reset()
    }

    public func setCollectionEnabled(_ enabled: Bool) {
        client.setCollectionEnabled(enabled)
    }
}

private struct FirebaseGoogleAnalyticsClient: GoogleAnalyticsClient {
    func logEvent(name: String, params: [String: AnalyticsValue]) {
        Analytics.logEvent(name, parameters: firebaseParameters(params))
    }

    func setUserId(_ userId: String?) {
        Analytics.setUserID(userId)
    }

    func setUserProperty(name: String, value: AnalyticsValue) {
        Analytics.setUserProperty(analyticsString(value), forName: name)
    }

    func reset() {
        Analytics.resetAnalyticsData()
    }

    func setCollectionEnabled(_ enabled: Bool) {
        Analytics.setAnalyticsCollectionEnabled(enabled)
    }
}

private func firebaseParameters(_ params: [String: AnalyticsValue]) -> [String: Any] {
    params.mapValues { value in
        switch value {
        case .string(let text):
            return text
        case .number(let number):
            return number
        case .bool(let flag):
            return flag
        }
    }
}

private func analyticsString(_ value: AnalyticsValue) -> String {
    switch value {
    case .string(let text):
        return text
    case .bool(let flag):
        return flag ? "true" : "false"
    case .number(let number):
        if number.rounded() == number, abs(number) < 1e15 {
            return String(Int64(number))
        }
        return String(number)
    }
}
