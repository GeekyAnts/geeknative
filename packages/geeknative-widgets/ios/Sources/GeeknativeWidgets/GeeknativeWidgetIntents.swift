import AppIntents
import Foundation
import SwiftUI
import WidgetKit

/// Registers `GeeknativeWidgets` `AppIntent` types with WidgetKit extension and app targets.
public struct GeeknativeWidgetsAppIntentsPackage: AppIntentsPackage {
    public init() {}
}

/// Interactive widget `AppIntent` (iOS 17+) that updates widget state directly from Home Screen taps
/// without requiring the host app process to be running, and records a `UserInteractionEvent`.
public struct GeeknativeWidgetActionIntent: AppIntent {
    public static let title: LocalizedStringResource = "Update Widget"
    public static let description = IntentDescription("Performs an interactive widget action and refreshes its snapshot.")
    public static let openAppWhenRun: Bool = false
    public static let isDiscoverable: Bool = false

    @Parameter(title: "Widget Name")
    public var widgetName: String

    @Parameter(title: "Target")
    public var target: String

    @Parameter(title: "Next Props JSON")
    public var nextPropsJson: String?

    @Parameter(title: "Patch Props JSON")
    public var patchPropsJson: String?

    public init() {
        self.widgetName = ""
        self.target = ""
        self.nextPropsJson = nil
        self.patchPropsJson = nil
    }

    public init(
        widgetName: String,
        target: String,
        nextPropsJson: String? = nil,
        patchPropsJson: String? = nil
    ) {
        self.widgetName = widgetName
        self.target = target
        self.nextPropsJson = nextPropsJson
        self.patchPropsJson = patchPropsJson
    }

    public init<Props: Encodable>(
        widgetName: String,
        target: String,
        nextProps: Props
    ) {
        self.widgetName = widgetName
        self.target = target
        if let data = try? JSONEncoder().encode(nextProps),
           let json = String(data: data, encoding: .utf8) {
            self.nextPropsJson = json
        } else {
            self.nextPropsJson = nil
        }
        self.patchPropsJson = nil
    }

    public func perform() async throws -> some IntentResult {
        guard !widgetName.isEmpty, !target.isEmpty else {
            return .result()
        }
        _ = WidgetsStore.applyInteraction(
            widgetName: widgetName,
            target: target,
            nextPropsJson: nextPropsJson,
            patchPropsJson: patchPropsJson
        )
        return .result()
    }
}

/// Interactive SwiftUI `Button` for Home Screen and Lock Screen widgets on iOS 17+.
/// Persists updated props or JSON patches immediately on tap and records a `UserInteractionEvent`.
public struct GeeknativeWidgetButton<Label: View>: View {
    private let intent: GeeknativeWidgetActionIntent
    private let label: () -> Label

    /// Replaces the widget's props with `nextProps` when pressed.
    public init<Props: Encodable>(
        widget: String,
        target: String,
        nextProps: Props,
        @ViewBuilder label: @escaping () -> Label
    ) {
        self.intent = GeeknativeWidgetActionIntent(widgetName: widget, target: target, nextProps: nextProps)
        self.label = label
    }

    /// Applies a JSON merge/delta patch (supporting `"$inc"` and `"$toggle"`) to the widget's stored props when pressed.
    public init(
        widget: String,
        target: String,
        patchJson: String,
        @ViewBuilder label: @escaping () -> Label
    ) {
        self.intent = GeeknativeWidgetActionIntent(
            widgetName: widget,
            target: target,
            nextPropsJson: nil,
            patchPropsJson: patchJson
        )
        self.label = label
    }

    /// Increments numeric field `field` by `delta` when pressed.
    public init(
        widget: String,
        target: String,
        incrementField field: String,
        by delta: Int = 1,
        @ViewBuilder label: @escaping () -> Label
    ) {
        let escaped = field.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
        let patch = #"{"$inc":{"\#(escaped)":\#(delta)}}"#
        self.intent = GeeknativeWidgetActionIntent(
            widgetName: widget,
            target: target,
            nextPropsJson: nil,
            patchPropsJson: patch
        )
        self.label = label
    }

    public var body: some View {
        Button(intent: intent) {
            label()
        }
    }
}

/// Interactive SwiftUI `Toggle` for Home Screen widgets on iOS 17+.
public struct GeeknativeWidgetToggle<Label: View>: View {
    private let isOn: Bool
    private let intent: GeeknativeWidgetActionIntent
    private let label: () -> Label

    public init(
        isOn: Bool,
        widget: String,
        target: String,
        toggleField field: String,
        @ViewBuilder label: @escaping () -> Label
    ) {
        self.isOn = isOn
        let escaped = field.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
        let patch = #"{"$toggle":["\#(escaped)"]}"#
        self.intent = GeeknativeWidgetActionIntent(
            widgetName: widget,
            target: target,
            nextPropsJson: nil,
            patchPropsJson: patch
        )
        self.label = label
    }

    public var body: some View {
        Toggle(isOn: isOn, intent: intent) {
            label()
        }
    }
}
