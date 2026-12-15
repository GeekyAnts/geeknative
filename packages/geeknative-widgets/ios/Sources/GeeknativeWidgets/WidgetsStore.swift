import Foundation
import WidgetKit

/// Thread-safe shared persistence layer between the host app and WidgetKit extensions.
/// Uses an App Group container directory when `GeeknativeWidgetsGroupIdentifier` is configured in Info.plist
/// (or overridden in tests), falling back to `UserDefaults(suiteName: "dev.geeknative.widgets")`.
public enum WidgetsStore: Sendable {
    public static let suiteName = "dev.geeknative.widgets"
    public static let groupInfoPlistKey = "GeeknativeWidgetsGroupIdentifier"

    private static let lock = NSLock()
    nonisolated(unsafe) private static var containerOverrideURL: URL?

    /// Overrides the shared container directory (used by unit tests to verify cross-process file sharing without App Group entitlements).
    public static func setContainerOverrideURL(_ url: URL?) {
        lock.lock()
        defer { lock.unlock() }
        containerOverrideURL = url
    }

    /// Configured App Group identifier from Info.plist, or `nil` if unconfigured.
    public static var configuredGroupIdentifier: String? {
        guard let raw = Bundle.main.object(forInfoDictionaryKey: groupInfoPlistKey) as? String else {
            return nil
        }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty || trimmed.contains("$(") {
            return nil
        }
        return trimmed
    }

    /// Root shared container URL when an App Group (or test override) is active.
    public static func sharedContainerURL() -> URL? {
        lock.lock()
        let override = containerOverrideURL
        lock.unlock()
        if let override {
            return override
        }
        guard let groupId = configuredGroupIdentifier else {
            return nil
        }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: groupId)
    }

    /// Shared `widgets` directory URL accessible to both the main app and widget extension, or `nil` without an App Group.
    public static func widgetsDirectoryURL() -> URL? {
        guard let container = sharedContainerURL() else {
            return nil
        }
        let dir = container
            .appendingPathComponent("Library", isDirectory: true)
            .appendingPathComponent("Application Support", isDirectory: true)
            .appendingPathComponent("GeeknativeWidgets", isDirectory: true)
            .appendingPathComponent("files", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            return dir
        } catch {
            return nil
        }
    }

    // MARK: - Widget Registration & Props

    public static func registerWidget(_ name: String, initialProps: [String: Any]?) {
        lock.lock()
        defer { lock.unlock() }
        setBoolLocked(true, forKey: widgetKey(name, "registered"))
        if let initialProps, let encoded = encodeJSONString(initialProps) {
            setStringLocked(encoded, forKey: widgetKey(name, "initial_props"))
        } else {
            removeValueLocked(forKey: widgetKey(name, "initial_props"))
        }
    }

    public static func isWidgetRegistered(_ name: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return boolLocked(forKey: widgetKey(name, "registered"))
    }

    public static func storeSnapshot(_ name: String, props: [String: Any], nowMillis: Int64? = nil) -> Bool {
        let timestamp = nowMillis ?? Int64(Date().timeIntervalSince1970 * 1000)
        let entries: [[String: Any]] = [["date": NSNumber(value: timestamp), "props": props]]
        guard let encodedProps = encodeJSONString(props),
              let encodedTimeline = encodeJSONString(entries) else {
            return false
        }
        lock.lock()
        setStringLocked(encodedProps, forKey: widgetKey(name, "snapshot"))
        setStringLocked(encodedTimeline, forKey: widgetKey(name, "timeline"))
        lock.unlock()
        return true
    }

    public static func storeTimeline(_ name: String, entries: [[String: Any]]) -> Bool {
        let sorted = entries.sorted { lhs, rhs in
            let leftDate = (lhs["date"] as? NSNumber)?.int64Value ?? 0
            let rightDate = (rhs["date"] as? NSNumber)?.int64Value ?? 0
            return leftDate < rightDate
        }
        guard let encoded = encodeJSONString(sorted) else { return false }
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let activeProps = resolveActivePropsFromEntries(sorted, atMillis: now)
        let encodedSnapshot = activeProps.flatMap { encodeJSONString($0) }

        lock.lock()
        setStringLocked(encoded, forKey: widgetKey(name, "timeline"))
        if let encodedSnapshot {
            setStringLocked(encodedSnapshot, forKey: widgetKey(name, "snapshot"))
        }
        lock.unlock()
        return true
    }

    public static func timeline(_ name: String) -> [[String: Any]] {
        lock.lock()
        let raw = stringLocked(forKey: widgetKey(name, "timeline"))
        lock.unlock()
        guard let raw,
              let data = raw.data(using: .utf8),
              let rows = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        return rows
    }

    /// Resolves the active props JSON dictionary at `date` (timeline -> snapshot -> initial_props).
    public static func effectivePropsObject(for name: String, at date: Date = .now) -> [String: Any]? {
        let millis = Int64(date.timeIntervalSince1970 * 1000)
        lock.lock()
        let timelineRaw = stringLocked(forKey: widgetKey(name, "timeline"))
        let snapshotRaw = stringLocked(forKey: widgetKey(name, "snapshot"))
        let initialRaw = stringLocked(forKey: widgetKey(name, "initial_props"))
        lock.unlock()

        if let timelineRaw,
           let data = timelineRaw.data(using: .utf8),
           let rows = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]],
           let resolved = resolveActivePropsFromEntries(rows, atMillis: millis) {
            return resolved
        }
        if let snapshotRaw,
           let data = snapshotRaw.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            return obj
        }
        if let initialRaw,
           let data = initialRaw.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            return obj
        }
        return nil
    }

    /// Decodes the active typed `Props` at `date`, or `nil` when nothing is stored or decoding fails.
    public static func effectiveProps<Props: Decodable>(
        for name: String,
        as type: Props.Type = Props.self,
        at date: Date = .now
    ) -> Props? {
        guard let object = effectivePropsObject(for: name, at: date),
              JSONSerialization.isValidJSONObject(object),
              let data = try? JSONSerialization.data(withJSONObject: object) else {
            return nil
        }
        return try? JSONDecoder().decode(Props.self, from: data)
    }

    /// Resolves scheduled timeline entries `(Date, Props)` for WidgetKit `TimelineProvider`.
    public static func resolvedTimelineEntries<Props: Decodable>(
        for name: String,
        defaultProps: Props,
        now: Date = .now
    ) -> [(date: Date, props: Props)] {
        let rows = timeline(name)
        let decoder = JSONDecoder()
        if !rows.isEmpty {
            let nowMillis = Int64(now.timeIntervalSince1970 * 1000)
            var pastCurrent: (Int64, Props)?
            var futureEntries: [(Date, Props)] = []
            var fallbackFirst: (Date, Props)?

            for row in rows {
                guard let dateNumber = row["date"] as? NSNumber,
                      let propsObj = row["props"] as? [String: Any],
                      JSONSerialization.isValidJSONObject(propsObj),
                      let data = try? JSONSerialization.data(withJSONObject: propsObj),
                      let decoded = try? decoder.decode(Props.self, from: data) else {
                    continue
                }
                let millis = dateNumber.int64Value
                let entryDate = Date(timeIntervalSince1970: TimeInterval(millis) / 1000.0)
                if fallbackFirst == nil {
                    fallbackFirst = (entryDate, decoded)
                }
                if millis <= nowMillis {
                    if pastCurrent == nil || millis >= pastCurrent!.0 {
                        pastCurrent = (millis, decoded)
                    }
                } else {
                    futureEntries.append((entryDate, decoded))
                }
            }

            futureEntries.sort { $0.0 < $1.0 }
            var result: [(Date, Props)] = []
            if let current = pastCurrent {
                result.append((now, current.1))
            } else if let first = fallbackFirst, futureEntries.isEmpty {
                result.append(first)
            } else if futureEntries.first.map({ $0.0.timeIntervalSince(now) > 1.0 }) == true {
                let initial = effectiveProps(for: name, as: Props.self, at: now) ?? defaultProps
                result.append((now, initial))
            }
            result.append(contentsOf: futureEntries)
            if !result.isEmpty {
                return result
            }
        }

        let current = effectiveProps(for: name, as: Props.self, at: now) ?? defaultProps
        return [(now, current)]
    }

    // MARK: - Dynamic Configuration Options

    public static func setConfigurationOptions(_ name: String, parameter: String, options: [[String: Any]]?) -> Bool {
        let key = widgetKey(name, "configuration.\(parameter)")
        lock.lock()
        defer { lock.unlock() }
        guard let options else {
            removeValueLocked(forKey: key)
            return true
        }
        guard let encoded = encodeJSONString(options) else {
            return false
        }
        setStringLocked(encoded, forKey: key)
        return true
    }

    public static func configurationOptions(_ name: String, parameter: String) -> [[String: Any]] {
        let key = widgetKey(name, "configuration.\(parameter)")
        lock.lock()
        let raw = stringLocked(forKey: key)
        lock.unlock()
        guard let raw,
              let data = raw.data(using: .utf8),
              let rows = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        return rows
    }

    // MARK: - Interactive Controls & User Interaction Queue

    /// Persists an interactive widget mutation (replacement `nextPropsJson` or merge/delta `patchPropsJson`),
    /// appends a `UserInteractionEvent`, and reloads the WidgetKit timeline.
    @discardableResult
    public static func applyInteraction(
        widgetName: String,
        target: String,
        nextPropsJson: String? = nil,
        patchPropsJson: String? = nil,
        notificationId: String? = nil
    ) -> [String: Any]? {
        let nowMillis = Int64(Date().timeIntervalSince1970 * 1000)
        var resolvedProps: [String: Any]?

        lock.lock()
        let current = currentPropsLocked(for: widgetName, atMillis: nowMillis) ?? [:]
        if let nextPropsJson,
           let data = nextPropsJson.data(using: .utf8),
           let nextObj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            resolvedProps = nextObj
        } else if let patchPropsJson,
                  let data = patchPropsJson.data(using: .utf8),
                  let patchObj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            resolvedProps = mergeProps(base: current, patch: patchObj)
        } else if !current.isEmpty {
            resolvedProps = current
        }

        if let resolvedProps,
           let encodedProps = encodeJSONString(resolvedProps),
           let encodedTimeline = encodeJSONString([["date": NSNumber(value: nowMillis), "props": resolvedProps]]) {
            setBoolLocked(true, forKey: widgetKey(widgetName, "registered"))
            setStringLocked(encodedProps, forKey: widgetKey(widgetName, "snapshot"))
            setStringLocked(encodedTimeline, forKey: widgetKey(widgetName, "timeline"))
        }

        var event: [String: Any] = [
            "source": widgetName,
            "target": target,
            "timestamp": NSNumber(value: nowMillis),
        ]
        if let resolvedProps {
            event["props"] = resolvedProps
        }
        if let notificationId {
            event["notification_id"] = notificationId
        }
        appendInteractionLocked(event)
        lock.unlock()

        WidgetCenter.shared.reloadTimelines(ofKind: widgetName)
        return resolvedProps
    }

    /// Atomically reads and clears all queued widget user interaction events.
    public static func takeInteractions() -> [[String: Any]] {
        lock.lock()
        defer { lock.unlock() }
        guard let raw = stringLocked(forKey: "widgets.interactions"),
              let data = raw.data(using: .utf8),
              let events = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            removeValueLocked(forKey: "widgets.interactions")
            return []
        }
        removeValueLocked(forKey: "widgets.interactions")
        return events
    }

    // MARK: - Live Activity Metadata

    static func registerLiveActivity(_ name: String) {
        lock.lock()
        defer { lock.unlock() }
        setBoolLocked(true, forKey: liveKey(name, "registered"))
    }

    static func isLiveActivityRegistered(_ name: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return boolLocked(forKey: liveKey(name, "registered"))
    }

    static func setLiveActivityURL(_ url: String, for name: String) {
        lock.lock()
        defer { lock.unlock() }
        setStringLocked(url, forKey: liveKey(name, "url"))
    }

    static func liveContentDate(for id: String) -> Int64? {
        lock.lock()
        defer { lock.unlock() }
        guard let raw = stringLocked(forKey: "live.activity.\(id).content_date"),
              let value = Int64(raw) else {
            return nil
        }
        return value
    }

    static func setLiveContentDate(_ millis: Int64, for id: String) {
        lock.lock()
        defer { lock.unlock() }
        setStringLocked(String(millis), forKey: "live.activity.\(id).content_date")
    }

    // MARK: - Internal Storage Primitives

    private static func widgetKey(_ name: String, _ field: String) -> String { "widget.\(name).\(field)" }
    private static func liveKey(_ name: String, _ field: String) -> String { "live.\(name).\(field)" }

    private static func stateFileURL() -> URL? {
        guard let container = containerOverrideURL ?? (configuredGroupIdentifier.flatMap {
            FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0)
        }) else {
            return nil
        }
        let dir = container
            .appendingPathComponent("Library", isDirectory: true)
            .appendingPathComponent("Application Support", isDirectory: true)
            .appendingPathComponent("GeeknativeWidgets", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("store.json", isDirectory: false)
    }

    private static func fallbackDefaults() -> UserDefaults {
        if let groupId = configuredGroupIdentifier, let groupDefaults = UserDefaults(suiteName: groupId) {
            return groupDefaults
        }
        return UserDefaults(suiteName: suiteName) ?? .standard
    }

    private static func readFileDictLocked() -> [String: Any]? {
        guard let fileURL = stateFileURL() else { return nil }
        guard let data = try? Data(contentsOf: fileURL),
              let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return [:]
        }
        return dict
    }

    private static func writeFileDictLocked(_ dict: [String: Any]) {
        guard let fileURL = stateFileURL(),
              JSONSerialization.isValidJSONObject(dict),
              let data = try? JSONSerialization.data(withJSONObject: dict) else {
            return
        }
        try? data.write(to: fileURL, options: [.atomic])
    }

    private static func stringLocked(forKey key: String) -> String? {
        if let dict = readFileDictLocked() {
            if let value = dict[key] as? String {
                return value
            }
        }
        return fallbackDefaults().string(forKey: key)
    }

    private static func setStringLocked(_ value: String, forKey key: String) {
        if var dict = readFileDictLocked() {
            dict[key] = value
            writeFileDictLocked(dict)
        }
        fallbackDefaults().set(value, forKey: key)
    }

    private static func boolLocked(forKey key: String) -> Bool {
        if let dict = readFileDictLocked() {
            if let value = dict[key] as? Bool {
                return value
            }
            if let number = dict[key] as? NSNumber {
                return number.boolValue
            }
        }
        return fallbackDefaults().bool(forKey: key)
    }

    private static func setBoolLocked(_ value: Bool, forKey key: String) {
        if var dict = readFileDictLocked() {
            dict[key] = value
            writeFileDictLocked(dict)
        }
        fallbackDefaults().set(value, forKey: key)
    }

    private static func removeValueLocked(forKey key: String) {
        if var dict = readFileDictLocked() {
            dict.removeValue(forKey: key)
            writeFileDictLocked(dict)
        }
        fallbackDefaults().removeObject(forKey: key)
    }

    private static func currentPropsLocked(for name: String, atMillis millis: Int64) -> [String: Any]? {
        if let timelineRaw = stringLocked(forKey: widgetKey(name, "timeline")),
           let data = timelineRaw.data(using: .utf8),
           let rows = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]],
           let resolved = resolveActivePropsFromEntries(rows, atMillis: millis) {
            return resolved
        }
        if let snapshotRaw = stringLocked(forKey: widgetKey(name, "snapshot")),
           let data = snapshotRaw.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            return obj
        }
        if let initialRaw = stringLocked(forKey: widgetKey(name, "initial_props")),
           let data = initialRaw.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            return obj
        }
        return nil
    }

    private static func appendInteractionLocked(_ event: [String: Any]) {
        var list: [[String: Any]] = []
        if let raw = stringLocked(forKey: "widgets.interactions"),
           let data = raw.data(using: .utf8),
           let existing = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
            list = existing
        }
        list.append(event)
        if list.count > 100 {
            list.removeFirst(list.count - 100)
        }
        if let encoded = encodeJSONString(list) {
            setStringLocked(encoded, forKey: "widgets.interactions")
        }
    }

    private static func resolveActivePropsFromEntries(_ entries: [[String: Any]], atMillis now: Int64) -> [String: Any]? {
        guard !entries.isEmpty else { return nil }
        var latestPast: (Int64, [String: Any])?
        var earliestAny: (Int64, [String: Any])?
        for entry in entries {
            guard let dateNum = entry["date"] as? NSNumber,
                  let props = entry["props"] as? [String: Any] else {
                continue
            }
            let millis = dateNum.int64Value
            if earliestAny == nil || millis < earliestAny!.0 {
                earliestAny = (millis, props)
            }
            if millis <= now && (latestPast == nil || millis >= latestPast!.0) {
                latestPast = (millis, props)
            }
        }
        return latestPast?.1 ?? earliestAny?.1
    }

    private static func mergeProps(base: [String: Any], patch: [String: Any]) -> [String: Any] {
        var result = base
        for (key, value) in patch {
            if key == "$inc", let increments = value as? [String: Any] {
                for (incKey, deltaVal) in increments {
                    let delta = (deltaVal as? NSNumber)?.doubleValue ?? 0
                    let existing = (result[incKey] as? NSNumber)?.doubleValue ?? 0
                    let sum = existing + delta
                    if floor(sum) == sum {
                        result[incKey] = NSNumber(value: Int64(sum))
                    } else {
                        result[incKey] = NSNumber(value: sum)
                    }
                }
            } else if key == "$toggle", let toggleKeys = value as? [String] {
                for toggleKey in toggleKeys {
                    let current = (result[toggleKey] as? Bool) ?? ((result[toggleKey] as? NSNumber)?.boolValue ?? false)
                    result[toggleKey] = !current
                }
            } else if value is NSNull {
                result.removeValue(forKey: key)
            } else {
                result[key] = value
            }
        }
        return result
    }

    private static func encodeJSONString(_ value: Any) -> String? {
        guard JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value),
              let text = String(data: data, encoding: .utf8) else {
            return nil
        }
        return text
    }
}
