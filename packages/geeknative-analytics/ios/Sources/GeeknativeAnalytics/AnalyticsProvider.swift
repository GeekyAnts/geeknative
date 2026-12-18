import Foundation

/// A param or user-property value. Nested objects are not a value.
public enum AnalyticsValue: Sendable, Equatable {
    case string(String)
    case number(Double)
    case bool(Bool)
}

/// One analytics platform. Register it once with `AnalyticsPlugin.use`.
public protocol AnalyticsProvider: Sendable {
    func track(name: String, params: [String: AnalyticsValue])
    func screen(name: String, params: [String: AnalyticsValue])
    func identify(userId: String?)
    func setUserProperty(name: String, value: AnalyticsValue)
    func reset()
    func setCollectionEnabled(_ enabled: Bool)
}
