import ActivityKit
import Foundation
import WidgetKit

/// Host plugin for `geeknative_widgets`. One `invoke` entry, same JSON envelope as a native module.
/// This mirrors expo-widgets: timelines and Live Activities on iOS, and `unavailable` for Android-only notifications.
public enum WidgetsPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await Host.call(method: method, payloadJson: payloadJson)
    }
}

private struct GeeknativeLiveActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var name: String
        var props: String
    }
}

@MainActor
private enum Host {
    static func call(method: String, payloadJson: String) async -> String {
        switch method {
        case "create_widget":
            return createWidget(payloadJson)
        case "reload":
            return reload(payloadJson)
        case "update_snapshot":
            return updateSnapshot(payloadJson)
        case "update_timeline":
            return updateTimeline(payloadJson)
        case "get_timeline":
            return getTimeline(payloadJson)
        case "set_configuration_parameter_enum":
            return setConfiguration(payloadJson)
        case "widgets_directory":
            return envelope(ok: nil)
        case "create_live_activity":
            return createLiveActivity(payloadJson)
        case "are_activities_enabled":
            return envelope(ok: ActivityAuthorizationInfo().areActivitiesEnabled)
        case "start":
            return await start(payloadJson)
        case "get_instances":
            return getInstances(payloadJson)
        case "update":
            return await update(payloadJson)
        case "end":
            return await end(payloadJson)
        case "get_id":
            return getId(payloadJson)
        case "get_push_token":
            return getPushToken(payloadJson)
        case "create_custom_notification", "post", "get", "get_active", "get_props", "update_notification", "cancel", "cancel_all":
            return envelope(error: "unavailable", message: "Custom notifications are not available on iOS")
        default:
            return envelope(error: "method_not_found", message: "Unknown widgets method '\(method)'")
        }
    }

    private static func createWidget(_ raw: String) -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let name = identifier(body["name"]) else { return invalidName() }
        switch jsonObject(body["initial_props"], allowMissing: true) {
        case .failure(let message):
            return message
        case .success(let props):
            Store.defaults.set(true, forKey: Store.widget(name, "registered"))
            if let props, let encoded = jsonString(props) {
                Store.defaults.set(encoded, forKey: Store.widget(name, "initial_props"))
            } else {
                Store.defaults.removeObject(forKey: Store.widget(name, "initial_props"))
            }
            return envelope(ok: nil)
        }
    }

    private static func reload(_ raw: String) -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let name = identifier(body["name"]) else { return invalidName() }
        WidgetCenter.shared.reloadTimelines(ofKind: name)
        return envelope(ok: nil)
    }

    private static func updateSnapshot(_ raw: String) -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let name = identifier(body["name"]) else { return invalidName() }
        guard Store.widgetRegistered(name) else { return missingWidget() }
        guard let props = requiredObject(body["props"]) else {
            return envelope(error: "invalid_payload", message: "props must be an object")
        }
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        guard storeTimeline(name, entries: [["date": NSNumber(value: now), "props": props]]) else {
            return envelope(error: "internal", message: "Could not store the widget snapshot")
        }
        if let encoded = jsonString(props) {
            Store.defaults.set(encoded, forKey: Store.widget(name, "snapshot"))
        }
        WidgetCenter.shared.reloadTimelines(ofKind: name)
        return envelope(ok: nil)
    }

    private static func updateTimeline(_ raw: String) -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let name = identifier(body["name"]) else { return invalidName() }
        guard let entries = timelineEntries(body["entries"]) else {
            return envelope(error: "invalid_payload", message: "entries must be an array of { date, props }")
        }
        guard Store.widgetRegistered(name) else { return missingWidget() }
        guard storeTimeline(name, entries: entries) else {
            return envelope(error: "internal", message: "Could not store the widget timeline")
        }
        WidgetCenter.shared.reloadTimelines(ofKind: name)
        return envelope(ok: nil)
    }

    private static func getTimeline(_ raw: String) -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let name = identifier(body["name"]) else { return invalidName() }
        return envelope(ok: Store.timeline(name))
    }

    private static func setConfiguration(_ raw: String) -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let name = identifier(body["name"]) else { return invalidName() }
        guard let parameter = text(body["parameter_name"]) else {
            return envelope(error: "invalid_payload", message: "parameter_name is required")
        }
        let key = Store.widget(name, "configuration.\(parameter)")
        if body["options"] == nil || body["options"] is NSNull {
            Store.defaults.removeObject(forKey: key)
        } else if let options = configurationOptions(body["options"]) {
            guard let encoded = jsonString(options) else {
                return envelope(error: "internal", message: "Could not store configuration options")
            }
            Store.defaults.set(encoded, forKey: key)
        } else {
            return envelope(error: "invalid_payload", message: "options must be an array of { name, value }")
        }
        WidgetCenter.shared.reloadTimelines(ofKind: name)
        return envelope(ok: nil)
    }

    private static func createLiveActivity(_ raw: String) -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let name = identifier(body["name"]) else { return invalidName() }
        Store.defaults.set(true, forKey: Store.live(name, "registered"))
        return envelope(ok: nil)
    }

    private static func start(_ raw: String) async -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let name = identifier(body["name"]) else { return invalidName() }
        guard Store.liveRegistered(name) else {
            return envelope(error: "missing_layout", message: "start needs create_live_activity first")
        }
        guard let props = requiredObject(body["props"]) else {
            return envelope(error: "invalid_payload", message: "props must be an object")
        }
        if let failure = optionalURL(body) { return failure }
        let stale: Int64?
        switch readMillis(body, "stale_date") {
        case .absent: stale = nil
        case .value(let number): stale = number
        case .invalid: return envelope(error: "invalid_payload", message: "stale_date must be unix milliseconds")
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            return envelope(error: "not_allowed", message: "Live Activities are disabled")
        }
        guard let propsJson = jsonString(props) else {
            return envelope(error: "invalid_payload", message: "props must be an object")
        }
        do {
            let state = GeeknativeLiveActivityAttributes.ContentState(name: name, props: propsJson)
            let content = ActivityContent(state: state, staleDate: date(stale))
            let activity = try await Activity.request(
                attributes: GeeknativeLiveActivityAttributes(),
                content: content,
                pushType: nil
            )
            if let url = body["url"] as? String {
                Store.defaults.set(url, forKey: Store.live(name, "url"))
            }
            return envelope(ok: ["id": activity.id])
        } catch {
            return envelope(error: "unavailable", message: error.localizedDescription)
        }
    }

    private static func getInstances(_ raw: String) -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let name = identifier(body["name"]) else { return invalidName() }
        guard Store.liveRegistered(name) else {
            return envelope(error: "missing_layout", message: "get_instances needs create_live_activity first")
        }
        let rows: [[String: Any]] = Activity<GeeknativeLiveActivityAttributes>.activities.compactMap { activity in
            guard activity.content.state.name == name else { return nil }
            return ["id": activity.id]
        }
        return envelope(ok: rows)
    }

    private static func update(_ raw: String) async -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let id = text(body["id"]) else { return invalidId() }
        guard let props = requiredObject(body["props"]) else {
            return envelope(error: "invalid_payload", message: "props must be an object")
        }
        let stale: Int64?
        switch readMillis(body, "stale_date") {
        case .absent: stale = nil
        case .value(let number): stale = number
        case .invalid: return envelope(error: "invalid_payload", message: "stale_date must be unix milliseconds")
        }
        guard let activity = activity(id) else { return missingActivity(id) }
        guard let propsJson = jsonString(props) else {
            return envelope(error: "invalid_payload", message: "props must be an object")
        }
        let state = GeeknativeLiveActivityAttributes.ContentState(name: activity.content.state.name, props: propsJson)
        await activity.update(ActivityContent(state: state, staleDate: date(stale)))
        return envelope(ok: nil)
    }

    private static func end(_ raw: String) async -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let id = text(body["id"]) else { return invalidId() }
        let props: [String: Any]?
        switch jsonObject(body["props"], allowMissing: true) {
        case .failure(let message):
            return message
        case .success(let value):
            props = value
        }
        let contentDate: Int64?
        switch readMillis(body, "content_date") {
        case .absent: contentDate = nil
        case .value(let number): contentDate = number
        case .invalid: return envelope(error: "invalid_payload", message: "content_date must be unix milliseconds")
        }
        if let contentDate, let previous = Store.defaults.object(forKey: Store.contentDate(id)) as? NSNumber,
           contentDate < previous.int64Value {
            return envelope(ok: nil)
        }
        let dismissal: ActivityUIDismissalPolicy
        switch policy(body["dismissal_policy"]) {
        case .invalid(let message):
            return message
        case .ready(let value):
            dismissal = value
        }
        guard let activity = activity(id) else { return missingActivity(id) }
        let content: ActivityContent<GeeknativeLiveActivityAttributes.ContentState>?
        if let props, let propsJson = jsonString(props) {
            let state = GeeknativeLiveActivityAttributes.ContentState(name: activity.content.state.name, props: propsJson)
            content = ActivityContent(state: state, staleDate: nil)
        } else {
            content = nil
        }
        await activity.end(content, dismissalPolicy: dismissal)
        if let contentDate {
            Store.defaults.set(NSNumber(value: contentDate), forKey: Store.contentDate(id))
        }
        return envelope(ok: nil)
    }

    private static func getId(_ raw: String) -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let id = text(body["id"]) else { return invalidId() }
        guard let activity = activity(id) else { return missingActivity(id) }
        return envelope(ok: activity.id)
    }

    private static func getPushToken(_ raw: String) -> String {
        guard let body = object(raw) else { return invalidObject() }
        guard let id = text(body["id"]) else { return invalidId() }
        guard let activity = activity(id) else { return missingActivity(id) }
        guard let token = activity.pushToken else { return envelope(ok: nil) }
        let hex = token.map { String(format: "%02x", $0) }.joined()
        return envelope(ok: hex)
    }

    private static func activity(_ id: String) -> Activity<GeeknativeLiveActivityAttributes>? {
        Activity<GeeknativeLiveActivityAttributes>.activities.first { $0.id == id }
    }

    private static func date(_ millis: Int64?) -> Date? {
        millis.map { Date(timeIntervalSince1970: TimeInterval($0) / 1000) }
    }
}

private enum Store {
    static let defaults = UserDefaults(suiteName: "dev.geeknative.widgets") ?? .standard

    static func widget(_ name: String, _ field: String) -> String { "widget.\(name).\(field)" }
    static func live(_ name: String, _ field: String) -> String { "live.\(name).\(field)" }
    static func contentDate(_ id: String) -> String { "live.activity.\(id).content_date" }

    static func widgetRegistered(_ name: String) -> Bool {
        defaults.bool(forKey: widget(name, "registered"))
    }

    static func liveRegistered(_ name: String) -> Bool {
        defaults.bool(forKey: live(name, "registered"))
    }

    static func timeline(_ name: String) -> [[String: Any]] {
        guard let text = defaults.string(forKey: widget(name, "timeline")),
              let data = text.data(using: .utf8),
              let rows = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        return rows
    }
}

private func storeTimeline(_ name: String, entries: [[String: Any]]) -> Bool {
    guard let encoded = jsonString(entries) else { return false }
    Store.defaults.set(encoded, forKey: Store.widget(name, "timeline"))
    return true
}

private func object(_ raw: String) -> [String: Any]? {
    guard let data = raw.data(using: .utf8),
          let value = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        return nil
    }
    return value
}

private func identifier(_ value: Any?) -> String? {
    guard let name = value as? String,
          name.range(of: "^[A-Za-z_][A-Za-z0-9_]*$", options: .regularExpression) != nil else {
        return nil
    }
    return name
}

private func text(_ value: Any?) -> String? {
    guard let text = value as? String, !text.isEmpty else { return nil }
    return text
}

private func requiredObject(_ value: Any?) -> [String: Any]? {
    value as? [String: Any]
}

private enum ObjectRead {
    case success([String: Any]?)
    case failure(String)
}

private func jsonObject(_ value: Any?, allowMissing: Bool) -> ObjectRead {
    if value == nil || value is NSNull {
        return allowMissing ? .success(nil) : .failure(envelope(error: "invalid_payload", message: "props must be an object"))
    }
    guard let object = value as? [String: Any] else {
        return .failure(envelope(error: "invalid_payload", message: "props must be an object"))
    }
    return .success(object)
}

private func millis(_ value: Any?) -> Int64? {
    guard let number = value as? NSNumber else { return nil }
    if CFGetTypeID(number) == CFBooleanGetTypeID() { return nil }
    return number.int64Value
}

private enum MillisRead {
    case absent
    case value(Int64)
    case invalid
}

private func readMillis(_ body: [String: Any], _ key: String) -> MillisRead {
    guard let value = body[key], !(value is NSNull) else { return .absent }
    guard let number = millis(value) else { return .invalid }
    return .value(number)
}

private func optionalURL(_ body: [String: Any]) -> String? {
    guard let value = body["url"] else { return nil }
    if value is NSNull { return nil }
    guard value is String else {
        return envelope(error: "invalid_payload", message: "url must be a string")
    }
    return nil
}

private func timelineEntries(_ value: Any?) -> [[String: Any]]? {
    guard let rows = value as? [Any] else { return nil }
    var stored: [[String: Any]] = []
    for row in rows {
        guard let entry = row as? [String: Any],
              let date = millis(entry["date"]),
              let props = entry["props"] as? [String: Any] else {
            return nil
        }
        stored.append(["date": NSNumber(value: date), "props": props])
    }
    return stored
}

private func configurationOptions(_ value: Any?) -> [[String: Any]]? {
    guard let rows = value as? [Any] else { return nil }
    var stored: [[String: Any]] = []
    for row in rows {
        guard let option = row as? [String: Any],
              let name = option["name"] as? String,
              let choice = option["value"] as? String else {
            return nil
        }
        var clean: [String: Any] = ["name": name, "value": choice]
        if let subtitle = option["subtitle"] as? String {
            clean["subtitle"] = subtitle
        } else if option["subtitle"] != nil && !(option["subtitle"] is NSNull) {
            return nil
        }
        stored.append(clean)
    }
    return stored
}

private enum PolicyRead {
    case ready(ActivityUIDismissalPolicy)
    case invalid(String)
}

private func policy(_ value: Any?) -> PolicyRead {
    if value == nil || value is NSNull { return .ready(.default) }
    if let name = value as? String {
        switch name {
        case "default": return .ready(.default)
        case "immediate": return .ready(.immediate)
        default:
            return .invalid(envelope(error: "invalid_payload", message: "dismissal_policy must be default, immediate, or { after }"))
        }
    }
    if let object = value as? [String: Any], let after = millis(object["after"]) {
        let date = Date(timeIntervalSince1970: TimeInterval(after) / 1000)
        let delta = date.timeIntervalSinceNow
        if delta < 0 || delta > 4 * 60 * 60 {
            return .invalid(envelope(error: "invalid_payload", message: "after must be within the next four hours"))
        }
        return .ready(.after(date))
    }
    return .invalid(envelope(error: "invalid_payload", message: "dismissal_policy must be default, immediate, or { after }"))
}

private func jsonString(_ value: Any) -> String? {
    guard JSONSerialization.isValidJSONObject(value),
          let data = try? JSONSerialization.data(withJSONObject: value),
          let text = String(data: data, encoding: .utf8) else {
        return nil
    }
    return text
}

private func invalidObject() -> String {
    envelope(error: "invalid_payload", message: "payload is not a JSON object")
}

private func invalidName() -> String {
    envelope(error: "invalid_payload", message: "name must be a widget identifier")
}

private func invalidId() -> String {
    envelope(error: "invalid_payload", message: "id is required")
}

private func missingWidget() -> String {
    envelope(error: "missing_layout", message: "update needs create_widget first")
}

private func missingActivity(_ id: String) -> String {
    envelope(error: "not_found", message: "Live Activity '\(id)' is not active")
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode widgets"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode widgets error"}"#
}
