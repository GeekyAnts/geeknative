import Foundation
import SwiftUI
@preconcurrency import WidgetKit

/// Runtime option for a dynamic widget configuration parameter.
public struct GeeknativeConfigurationOption: Codable, Sendable, Equatable, Identifiable {
    public var id: String { value }
    public let name: String
    public let value: String
    public let subtitle: String?

    public init(name: String, value: String, subtitle: String? = nil) {
        self.name = name
        self.value = value
        self.subtitle = subtitle
    }
}

/// Rendering context supplied to a native SwiftUI GeekNative widget view.
public struct GeeknativeWidgetEnvironment: Sendable {
    public let family: WidgetFamily
    public let colorScheme: ColorScheme
    public let renderingMode: WidgetRenderingMode
    public let isLuminanceReduced: Bool
    public let showsWidgetLabel: Bool
    public let contentMargins: EdgeInsets
    public let date: Date
    public let configuration: [String: String]
    public let isPlaceholder: Bool

    public init(
        family: WidgetFamily,
        colorScheme: ColorScheme = .light,
        renderingMode: WidgetRenderingMode = .fullColor,
        isLuminanceReduced: Bool = false,
        showsWidgetLabel: Bool = false,
        contentMargins: EdgeInsets = EdgeInsets(),
        date: Date = .now,
        configuration: [String: String] = [:],
        isPlaceholder: Bool = false
    ) {
        self.family = family
        self.colorScheme = colorScheme
        self.renderingMode = renderingMode
        self.isLuminanceReduced = isLuminanceReduced
        self.showsWidgetLabel = showsWidgetLabel
        self.contentMargins = contentMargins
        self.date = date
        self.configuration = configuration
        self.isPlaceholder = isPlaceholder
    }

    /// Canonical family string matching `contracts/widgets.json` and `PlacedWidget.family`.
    public var familyName: String {
        Self.familyIdentifier(family)
    }

    public static func familyIdentifier(_ family: WidgetFamily) -> String {
        switch family {
        case .systemSmall: return "systemSmall"
        case .systemMedium: return "systemMedium"
        case .systemLarge: return "systemLarge"
        case .systemExtraLarge: return "systemExtraLarge"
        case .accessoryCircular: return "accessoryCircular"
        case .accessoryRectangular: return "accessoryRectangular"
        case .accessoryInline: return "accessoryInline"
        default: return String(describing: family)
        }
    }
}

/// Timeline entry decoded from `WidgetsStore` for a typed SwiftUI WidgetKit widget.
public struct GeeknativeWidgetEntry<Props: Codable & Sendable>: WidgetKit.TimelineEntry, Sendable {
    public let date: Date
    public let props: Props
    public let configuration: [String: String]
    public let isPlaceholder: Bool

    public init(
        date: Date,
        props: Props,
        configuration: [String: String] = [:],
        isPlaceholder: Bool = false
    ) {
        self.date = date
        self.props = props
        self.configuration = configuration
        self.isPlaceholder = isPlaceholder
    }
}

/// `TimelineProvider` backed by `WidgetsStore` (initial props, snapshots, scheduled timelines, and interactive updates).
public struct GeeknativeTimelineProvider<Props: Codable & Sendable>: WidgetKit.TimelineProvider {
    public typealias Entry = GeeknativeWidgetEntry<Props>

    public let name: String
    public let defaultProps: Props
    public let defaultConfiguration: [String: String]

    public init(
        name: String,
        defaultProps: Props,
        defaultConfiguration: [String: String] = [:]
    ) {
        self.name = name
        self.defaultProps = defaultProps
        self.defaultConfiguration = defaultConfiguration
    }

    public func placeholder(in context: Context) -> Entry {
        let props = WidgetsStore.effectiveProps(for: name, as: Props.self) ?? defaultProps
        return Entry(
            date: .now,
            props: props,
            configuration: defaultConfiguration,
            isPlaceholder: true
        )
    }

    public func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        let props = WidgetsStore.effectiveProps(for: name, as: Props.self) ?? defaultProps
        completion(
            Entry(
                date: .now,
                props: props,
                configuration: defaultConfiguration,
                isPlaceholder: context.isPreview && WidgetsStore.effectivePropsObject(for: name) == nil
            )
        )
    }

    public func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let now = Date()
        let resolved = WidgetsStore.resolvedTimelineEntries(for: name, defaultProps: defaultProps, now: now)
        let entries = resolved.map { pair in
            Entry(date: pair.date, props: pair.props, configuration: defaultConfiguration, isPlaceholder: false)
        }
        let hasFuture = entries.contains { $0.date.timeIntervalSince(now) > 1.0 }
        let policy: TimelineReloadPolicy = hasFuture ? .atEnd : .never
        completion(Timeline(entries: entries, policy: policy))
    }
}

/// SwiftUI host container that extracts WidgetKit `@Environment` properties and applies `.containerBackground(for: .widget)`.
public struct GeeknativeWidgetHostView<Props: Codable & Sendable, Content: View, Background: View>: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.widgetRenderingMode) private var renderingMode
    @Environment(\.isLuminanceReduced) private var isLuminanceReduced
    @Environment(\.showsWidgetLabel) private var showsWidgetLabel
    @Environment(\.widgetContentMargins) private var contentMargins

    private let entry: GeeknativeWidgetEntry<Props>
    private let content: (Props, GeeknativeWidgetEnvironment) -> Content
    private let background: () -> Background

    public init(
        entry: GeeknativeWidgetEntry<Props>,
        @ViewBuilder content: @escaping (Props, GeeknativeWidgetEnvironment) -> Content,
        @ViewBuilder background: @escaping () -> Background
    ) {
        self.entry = entry
        self.content = content
        self.background = background
    }

    public var body: some View {
        let env = GeeknativeWidgetEnvironment(
            family: family,
            colorScheme: colorScheme,
            renderingMode: renderingMode,
            isLuminanceReduced: isLuminanceReduced,
            showsWidgetLabel: showsWidgetLabel,
            contentMargins: contentMargins,
            date: entry.date,
            configuration: entry.configuration,
            isPlaceholder: entry.isPlaceholder
        )
        content(entry.props, env)
            .containerBackground(for: .widget) {
                background()
            }
    }
}

/// Declarative protocol for defining a native SwiftUI Home Screen or Lock Screen widget backed by `GeeknativeWidgets`.
public protocol GeeknativeHomeWidget: Widget {
    associatedtype Props: Codable & Sendable
    associatedtype WidgetBody: View
    associatedtype WidgetBackground: View = Color

    static var kind: String { get }
    static var displayName: String { get }
    static var widgetDescription: String { get }
    static var supportedFamilies: [WidgetFamily] { get }
    static var defaultProps: Props { get }

    @ViewBuilder
    func render(props: Props, environment: GeeknativeWidgetEnvironment) -> WidgetBody

    @ViewBuilder
    var widgetBackground: WidgetBackground { get }
}

public extension GeeknativeHomeWidget {
    static var supportedFamilies: [WidgetFamily] {
        [.systemSmall, .systemMedium, .systemLarge]
    }

    func makeWidgetConfiguration() -> some WidgetConfiguration {
        StaticConfiguration(
            kind: Self.kind,
            provider: GeeknativeTimelineProvider(name: Self.kind, defaultProps: Self.defaultProps)
        ) { entry in
            GeeknativeWidgetHostView(
                entry: entry,
                content: { props, env in
                    render(props: props, environment: env)
                },
                background: {
                    widgetBackground
                }
            )
        }
        .configurationDisplayName(Self.displayName)
        .description(Self.widgetDescription)
        .supportedFamilies(Self.supportedFamilies)
    }

    var body: some WidgetConfiguration {
        makeWidgetConfiguration()
    }
}

public extension GeeknativeHomeWidget where WidgetBackground == Color {
    var widgetBackground: Color {
        Color(.systemBackground)
    }
}
