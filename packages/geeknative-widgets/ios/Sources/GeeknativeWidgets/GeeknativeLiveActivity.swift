import ActivityKit
import Foundation
import SwiftUI
import WidgetKit

/// Shared `ActivityAttributes` used by `WidgetsPlugin` Live Activities and WidgetKit `ActivityConfiguration`.
public struct GeeknativeLiveActivityAttributes: ActivityAttributes, Sendable {
    public struct ContentState: Codable, Hashable, Sendable {
        public var name: String
        public var props: String

        public init(name: String, props: String) {
            self.name = name
            self.props = props
        }

        /// Decodes the JSON `props` payload into a strongly typed Swift `Decodable` struct.
        public func decodeProps<Props: Decodable>(_ type: Props.Type = Props.self) -> Props? {
            guard let data = props.data(using: .utf8) else { return nil }
            return try? JSONDecoder().decode(Props.self, from: data)
        }
    }

    public init() {}
}
