import EventKit
import EventKitUI
import UIKit

/// Host plugin for `geeknative_calendar`. One `invoke` entry, same JSON envelope as a native module.
public enum CalendarPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "get_calendar_permissions":
            return await CalendarHost.shared.calendarPermissions(payloadJson, request: false)
        case "request_calendar_permissions":
            return await CalendarHost.shared.calendarPermissions(payloadJson, request: true)
        case "get_reminders_permissions":
            return await CalendarHost.shared.reminderPermissions(request: false)
        case "request_reminders_permissions":
            return await CalendarHost.shared.reminderPermissions(request: true)
        case "get_calendars":
            return await CalendarHost.shared.getCalendars(payloadJson)
        case "get_calendar":
            return await CalendarHost.shared.getCalendar(payloadJson)
        case "create_calendar":
            return await CalendarHost.shared.createCalendar(payloadJson)
        case "update_calendar":
            return await CalendarHost.shared.updateCalendar(payloadJson)
        case "delete_calendar":
            return await CalendarHost.shared.deleteCalendar(payloadJson)
        case "get_default_calendar_sync":
            return await CalendarHost.shared.defaultCalendar()
        case "present_picker":
            return await CalendarHost.shared.presentPicker()
        case "get_sources_sync":
            return await CalendarHost.shared.sources()
        case "list_events":
            return await CalendarHost.shared.listEvents(payloadJson, single: false)
        case "list_calendar_events":
            return await CalendarHost.shared.listEvents(payloadJson, single: true)
        case "get_event":
            return await CalendarHost.shared.getEvent(payloadJson)
        case "create_event":
            return await CalendarHost.shared.createEvent(payloadJson)
        case "update_event":
            return await CalendarHost.shared.updateEvent(payloadJson)
        case "delete_event":
            return await CalendarHost.shared.deleteEvent(payloadJson)
        case "get_occurrence_sync":
            return await CalendarHost.shared.occurrence(payloadJson)
        case "get_attendees":
            return await CalendarHost.shared.attendees(payloadJson)
        case "create_attendee", "update_attendee", "delete_attendee":
            return envelope(error: "unavailable", message: "Attendee changes are not available")
        case "add_event_with_form":
            return await CalendarHost.shared.addEventWithForm(payloadJson)
        case "edit_event_in_calendar":
            return await CalendarHost.shared.editEvent(payloadJson)
        case "open_event_in_calendar":
            return await CalendarHost.shared.openEvent(payloadJson)
        case "get_extended_properties", "set_extended_property", "delete_extended_property":
            return envelope(error: "unavailable", message: "Extended properties are not available")
        case "list_reminders":
            return await CalendarHost.shared.listReminders(payloadJson)
        case "get_reminder":
            return await CalendarHost.shared.getReminder(payloadJson)
        case "create_reminder":
            return await CalendarHost.shared.createReminder(payloadJson)
        case "update_reminder":
            return await CalendarHost.shared.updateReminder(payloadJson)
        case "delete_reminder":
            return await CalendarHost.shared.deleteReminder(payloadJson)
        default:
            return envelope(error: "method_not_found", message: "Unknown calendar method '\(method)'")
        }
    }
}

private let dateMessage = "JSON String could not be interpreted as a date. Expected format: YYYY-MM-DD'T'HH:mm:ss.sssZ"

@MainActor
final class CalendarHost {
    static let shared = CalendarHost()
    let store = EKEventStore()
    private var dialogOpen = false
    private var editSession: EditSession?
    private var viewSession: ViewSession?
    private var pickerSession: PickerSession?

    func calendarPermissions(_ payloadJson: String, request: Bool) async -> String {
        let body = payload(payloadJson)
        guard let body else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        let writeOnly = body["write_only"] as? Bool ?? false
        let key = writeOnly ? "NSCalendarsWriteOnlyAccessUsageDescription" : "NSCalendarsFullAccessUsageDescription"
        if request, Bundle.main.object(forInfoDictionaryKey: key) == nil {
            return envelope(error: "not_allowed", message: "This app is missing \(key), so calendar methods will fail. Add this key to your bundle's Info.plist")
        }
        if request {
            do {
                if writeOnly {
                    _ = try await store.requestWriteOnlyAccessToEvents()
                } else {
                    _ = try await store.requestFullAccessToEvents()
                }
            } catch {
                return permissionResponse(writeOnly: writeOnly)
            }
        }
        return permissionResponse(writeOnly: writeOnly)
    }

    func reminderPermissions(request: Bool) async -> String {
        if request, Bundle.main.object(forInfoDictionaryKey: "NSRemindersFullAccessUsageDescription") == nil {
            return envelope(error: "not_allowed", message: "This app is missing NSRemindersFullAccessUsageDescription, so reminders methods will fail. Add this key to your bundle's Info.plist")
        }
        if request {
            do { _ = try await store.requestFullAccessToReminders() } catch {
                return reminderResponse()
            }
        }
        return reminderResponse()
    }

    func getCalendars(_ payloadJson: String) -> String {
        let body = payload(payloadJson)
        guard let body else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        let entity = body["entity_type"] as? String
        if let entity, entity != "event", entity != "reminder" {
            return envelope(error: "invalid_payload", message: "Calendar entityType \(entity) is not supported")
        }
        if entity == nil {
            if let denied = requireFullCalendar() { return denied }
            if let denied = requireReminders() { return denied }
        } else if entity == "reminder" {
            if let denied = requireReminders() { return denied }
        } else if eventAccess() == .writeOnly {
            guard let calendar = store.defaultCalendarForNewEvents else { return envelope(ok: [] as [Any]) }
            return envelope(ok: [calendarJson(calendar, entity: "event")])
        } else if let denied = requireFullCalendar() {
            return denied
        }
        let type: EKEntityType = entity == "reminder" ? .reminder : .event
        let calendars = entity == nil
            ? store.calendars(for: .event) + store.calendars(for: .reminder)
            : store.calendars(for: type)
        return envelope(ok: calendars.map { calendarJson($0, entity: entityType($0)) })
    }

    func getCalendar(_ payloadJson: String) -> String {
        guard let id = stringId(payloadJson, key: "id", missing: "CalendarId is required") else { return idError(payloadJson, "id", "CalendarId is required") }
        if let denied = requireFullCalendar() { return denied }
        guard let calendar = store.calendar(withIdentifier: id) else {
            return envelope(error: "not_found", message: "Calendar with id \(id) could not be found")
        }
        return envelope(ok: calendarJson(calendar, entity: entityType(calendar)))
    }

    func createCalendar(_ payloadJson: String) -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        if let denied = requireFullCalendar() { return denied }
        let entity = (body["entity_type"] as? String) ?? "event"
        guard entity == "event" || entity == "reminder" else {
            return envelope(error: "invalid_payload", message: "Calendar entityType \(entity) is not supported")
        }
        let calendar = EKCalendar(for: entity == "reminder" ? .reminder : .event, eventStore: store)
        calendar.title = (body["title"] as? String) ?? ""
        if let source = resolveSource(body) {
            calendar.source = source
        } else {
            return envelope(error: "not_found", message: "Source with id \(body["source_id"] as? String ?? "") was not found")
        }
        if let color = body["color"] as? String {
            guard let parsed = cgColor(color) else { return envelope(error: "invalid_payload", message: "Invalid color: \(color)") }
            calendar.cgColor = parsed
        }
        do {
            try store.saveCalendar(calendar, commit: true)
        } catch {
            return envelope(error: "not_allowed", message: error.localizedDescription)
        }
        return envelope(ok: calendarJson(calendar, entity: entity))
    }

    func updateCalendar(_ payloadJson: String) -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        guard let id = body["id"] as? String, !id.isEmpty else { return envelope(error: "invalid_payload", message: "CalendarId is required") }
        if let denied = requireFullCalendar() { return denied }
        guard let calendar = store.calendar(withIdentifier: id) else {
            return envelope(error: "not_found", message: "Calendar with id \(id) could not be found")
        }
        guard calendar.allowsContentModifications else {
            return envelope(error: "not_allowed", message: "Calendar \(id) is immutable and cannot be modified")
        }
        if body.keys.contains("title") {
            if body["title"] is NSNull { calendar.title = "" } else if let title = body["title"] as? String { calendar.title = title }
        }
        if body.keys.contains("color") {
            if body["color"] is NSNull {
                calendar.cgColor = nil
            } else if let color = body["color"] as? String {
                guard let parsed = cgColor(color) else { return envelope(error: "invalid_payload", message: "Invalid color: \(color)") }
                calendar.cgColor = parsed
            }
        }
        if body.keys.contains("time_zone"), let zone = body["time_zone"] as? String, TimeZone(identifier: zone) == nil {
            return envelope(error: "invalid_payload", message: "Invalid time zone: \(zone)")
        }
        do { try store.saveCalendar(calendar, commit: true) } catch {
            return envelope(error: "not_allowed", message: error.localizedDescription)
        }
        return envelope(ok: NSNull())
    }

    func deleteCalendar(_ payloadJson: String) -> String {
        guard let id = stringId(payloadJson, key: "id", missing: "CalendarId is required") else { return idError(payloadJson, "id", "CalendarId is required") }
        if let denied = requireFullCalendar() { return denied }
        guard let calendar = store.calendar(withIdentifier: id) else {
            return envelope(error: "not_found", message: "Calendar with id \(id) could not be found")
        }
        guard calendar.allowsContentModifications else {
            return envelope(error: "not_allowed", message: "Calendar \(id) is immutable and cannot be modified")
        }
        do { try store.removeCalendar(calendar, commit: true) } catch {
            return envelope(error: "not_allowed", message: error.localizedDescription)
        }
        return envelope(ok: NSNull())
    }

    func defaultCalendar() -> String {
        if let denied = requireFullCalendar() { return denied }
        guard let calendar = store.defaultCalendarForNewEvents else {
            return envelope(error: "not_found", message: "Could not find the default calendar")
        }
        return envelope(ok: calendarJson(calendar, entity: "event"))
    }

    func sources() -> String {
        if let denied = requireFullCalendar() { return denied }
        return envelope(ok: store.sources.map { sourceJson($0) })
    }

    func listEvents(_ payloadJson: String, single: Bool) -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        if let denied = requireFullCalendar() { return denied }
        let ids: [String]
        if single {
            guard let id = body["calendar_id"] as? String, !id.isEmpty else { return envelope(error: "invalid_payload", message: "CalendarId is required") }
            ids = [id]
        } else if let values = body["calendar_ids"] as? [String] {
            ids = values
        } else {
            return envelope(error: "invalid_payload", message: "Missing parameter: calendar_ids")
        }
        guard let start = dateValue(body["start_date"]), let end = dateValue(body["end_date"]) else {
            return envelope(error: "invalid_payload", message: dateMessage)
        }
        var calendars: [EKCalendar] = []
        for id in ids {
            guard let calendar = store.calendar(withIdentifier: id) else {
                return envelope(error: "not_found", message: "Calendar with id \(id) could not be found")
            }
            calendars.append(calendar)
        }
        let predicate = store.predicateForEvents(withStart: start, end: end, calendars: calendars.isEmpty ? nil : calendars)
        let events = store.events(matching: predicate)
        return envelope(ok: events.map { eventJson($0) })
    }

    func getEvent(_ payloadJson: String) -> String {
        guard let id = stringId(payloadJson, key: "id", missing: "Event Id is required") else { return idError(payloadJson, "id", "Event Id is required") }
        if let denied = requireFullCalendar() { return denied }
        guard let event = event(id: id, instance: nil) else {
            return envelope(error: "not_found", message: "Event with id \(id) could not be found")
        }
        return envelope(ok: eventJson(event))
    }

    func createEvent(_ payloadJson: String) -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        guard let calendarId = body["calendar_id"] as? String, !calendarId.isEmpty else {
            return envelope(error: "invalid_payload", message: "CalendarId is required")
        }
        if eventAccess() == .none { return permissionDenied("calendar") }
        guard let calendar = store.calendar(withIdentifier: calendarId) else {
            return envelope(error: "not_found", message: "Calendar with id \(calendarId) could not be found")
        }
        if calendar.allowedEntityTypes.isDisjoint(with: EKEntityMask.event) {
            return envelope(error: "invalid_payload", message: "Calendar with id \(calendarId) is not of type `event`")
        }
        guard let start = dateValue(body["start_date"]), let end = dateValue(body["end_date"]) else {
            return envelope(error: "invalid_payload", message: dateMessage)
        }
        let event = EKEvent(eventStore: store)
        event.calendar = calendar
        event.startDate = start
        event.endDate = end
        if let failure = apply(body, to: event, creating: true) { return failure }
        do { try store.save(event, span: .thisEvent, commit: true) } catch {
            return envelope(error: "not_allowed", message: error.localizedDescription)
        }
        return envelope(ok: eventJson(event))
    }

    func updateEvent(_ payloadJson: String) -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        guard let id = body["id"] as? String, !id.isEmpty else { return envelope(error: "invalid_payload", message: "Event Id is required") }
        if let denied = requireFullCalendar() { return denied }
        let instance = dateValue(body["instance_start_date"])
        if body["instance_start_date"] != nil, !(body["instance_start_date"] is NSNull), instance == nil {
            return envelope(error: "invalid_payload", message: dateMessage)
        }
        guard let event = event(id: id, instance: instance) else {
            return envelope(error: "not_found", message: "Event with id \(id) could not be found")
        }
        if let failure = apply(body, to: event, creating: false) { return failure }
        let span: EKSpan = (body["future_events"] as? Bool ?? false) ? .futureEvents : .thisEvent
        do { try store.save(event, span: span, commit: true) } catch {
            return envelope(error: "not_allowed", message: error.localizedDescription)
        }
        return envelope(ok: NSNull())
    }

    func deleteEvent(_ payloadJson: String) -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        guard let id = body["id"] as? String, !id.isEmpty else { return envelope(error: "invalid_payload", message: "Event Id is required") }
        if let denied = requireFullCalendar() { return denied }
        let instance = dateValue(body["instance_start_date"])
        if body["instance_start_date"] != nil, !(body["instance_start_date"] is NSNull), instance == nil {
            return envelope(error: "invalid_payload", message: dateMessage)
        }
        guard let event = event(id: id, instance: instance) else {
            return envelope(error: "not_found", message: "Event with id \(id) could not be found")
        }
        let span: EKSpan = (body["future_events"] as? Bool ?? false) ? .futureEvents : .thisEvent
        do { try store.remove(event, span: span, commit: true) } catch {
            return envelope(error: "not_allowed", message: error.localizedDescription)
        }
        return envelope(ok: NSNull())
    }

    func occurrence(_ payloadJson: String) -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        guard let id = body["id"] as? String, !id.isEmpty else { return envelope(error: "invalid_payload", message: "Event Id is required") }
        if let denied = requireFullCalendar() { return denied }
        let instance = dateValue(body["instance_start_date"])
        if body["instance_start_date"] != nil, !(body["instance_start_date"] is NSNull), instance == nil {
            return envelope(error: "invalid_payload", message: dateMessage)
        }
        guard let event = event(id: id, instance: instance) else {
            return envelope(error: "not_found", message: "Event with id \(id) could not be found")
        }
        return envelope(ok: eventJson(event))
    }

    func attendees(_ payloadJson: String) -> String {
        guard let id = stringId(payloadJson, key: "event_id", missing: "Event Id is required") else { return idError(payloadJson, "event_id", "Event Id is required") }
        if let denied = requireFullCalendar() { return denied }
        guard let event = event(id: id, instance: nil) else {
            return envelope(error: "not_found", message: "Event with id \(id) could not be found")
        }
        let rows = (event.attendees ?? []).map { attendeeJson($0) }
        return envelope(ok: rows)
    }

    func listReminders(_ payloadJson: String) async -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        guard let calendarId = body["calendar_id"] as? String, !calendarId.isEmpty else {
            return envelope(error: "invalid_payload", message: "CalendarId is required")
        }
        if let denied = requireReminders() { return denied }
        guard let calendar = store.calendar(withIdentifier: calendarId) else {
            return envelope(error: "not_found", message: "Calendar with id \(calendarId) could not be found")
        }
        if let status = body["status"] as? String, status != "completed", status != "incomplete" {
            return envelope(error: "invalid_payload", message: "`\(status)` is not a valid reminder status")
        }
        let start = dateValue(body["start_date"])
        let end = dateValue(body["end_date"])
        if (body["start_date"] != nil && !(body["start_date"] is NSNull) && start == nil)
            || (body["end_date"] != nil && !(body["end_date"] is NSNull) && end == nil) {
            return envelope(error: "invalid_payload", message: dateMessage)
        }
        let status = body["status"] as? String
        let rows = await fetchReminders(calendars: [calendar], status: status, start: start, end: end)
        return envelope(ok: rows.map { reminderJson($0) })
    }

    func getReminder(_ payloadJson: String) -> String {
        guard let id = stringId(payloadJson, key: "id", missing: "Missing parameter: id") else { return idError(payloadJson, "id", "Missing parameter: id") }
        if let denied = requireReminders() { return denied }
        guard let reminder = store.calendarItem(withIdentifier: id) as? EKReminder else {
            return envelope(error: "not_found", message: "Reminder with id \(id) could not be found")
        }
        return envelope(ok: reminderJson(reminder))
    }

    func createReminder(_ payloadJson: String) -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        guard let calendarId = body["calendar_id"] as? String, !calendarId.isEmpty else {
            return envelope(error: "invalid_payload", message: "CalendarId is required")
        }
        if let denied = requireReminders() { return denied }
        guard let calendar = store.calendar(withIdentifier: calendarId) else {
            return envelope(error: "not_found", message: "Calendar with id \(calendarId) could not be found")
        }
        if calendar.allowedEntityTypes.isDisjoint(with: EKEntityMask.reminder) {
            return envelope(error: "invalid_payload", message: "Calendar with id \(calendarId) is not of type `reminder`")
        }
        if body["recurrence_rule"] is [String: Any], dateValue(body["due_date"]) == nil {
            return envelope(error: "invalid_payload", message: "A repeating reminder must have a due date.")
        }
        let reminder = EKReminder(eventStore: store)
        reminder.calendar = calendar
        if let failure = applyReminder(body, to: reminder) { return failure }
        do { try store.save(reminder, commit: true) } catch {
            return envelope(error: "not_allowed", message: "Reminder \(reminder.title ?? "") could not be created")
        }
        return envelope(ok: reminderJson(reminder))
    }

    func updateReminder(_ payloadJson: String) -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        guard let id = body["id"] as? String, !id.isEmpty else { return envelope(error: "invalid_payload", message: "Missing parameter: id") }
        if let denied = requireReminders() { return denied }
        guard let reminder = store.calendarItem(withIdentifier: id) as? EKReminder else {
            return envelope(error: "not_found", message: "Reminder with id \(id) could not be found")
        }
        if let failure = applyReminder(body, to: reminder) { return failure }
        do { try store.save(reminder, commit: true) } catch {
            return envelope(error: "not_allowed", message: error.localizedDescription)
        }
        return envelope(ok: NSNull())
    }

    func deleteReminder(_ payloadJson: String) -> String {
        guard let id = stringId(payloadJson, key: "id", missing: "Missing parameter: id") else { return idError(payloadJson, "id", "Missing parameter: id") }
        if let denied = requireReminders() { return denied }
        guard let reminder = store.calendarItem(withIdentifier: id) as? EKReminder else {
            return envelope(error: "not_found", message: "Reminder with id \(id) could not be found")
        }
        do { try store.remove(reminder, commit: true) } catch {
            return envelope(error: "not_allowed", message: error.localizedDescription)
        }
        return envelope(ok: NSNull())
    }

    func addEventWithForm(_ payloadJson: String) async -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        guard let calendarId = body["calendar_id"] as? String, !calendarId.isEmpty else {
            return envelope(error: "invalid_payload", message: "CalendarId is required")
        }
        if eventAccess() == .none { return permissionDenied("calendar") }
        guard let calendar = store.calendar(withIdentifier: calendarId) else {
            return envelope(error: "not_found", message: "Calendar with id \(calendarId) could not be found")
        }
        if dialogOpen { return dialogBusy() }
        guard let presenter = topViewController() else { return noPresenter() }
        let event = EKEvent(eventStore: store)
        event.calendar = calendar
        if body["start_date"] != nil || body["end_date"] != nil {
            guard let start = dateValue(body["start_date"]), let end = dateValue(body["end_date"]) else {
                return envelope(error: "invalid_payload", message: dateMessage)
            }
            event.startDate = start
            event.endDate = end
        }
        if let failure = apply(body, to: event, creating: true) { return failure }
        let controller = EKEventEditViewController()
        controller.eventStore = store
        controller.event = event
        return await presentEdit(controller, from: presenter)
    }

    func editEvent(_ payloadJson: String) async -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        guard let id = body["event_id"] as? String, !id.isEmpty else { return envelope(error: "invalid_payload", message: "Event Id is required") }
        if let denied = requireFullCalendar() { return denied }
        let instance = dateValue(body["instance_start_date"])
        if body["instance_start_date"] != nil, !(body["instance_start_date"] is NSNull), instance == nil {
            return envelope(error: "invalid_payload", message: dateMessage)
        }
        guard let event = event(id: id, instance: instance) else {
            return envelope(error: "not_found", message: "Event with id \(id) could not be found")
        }
        if dialogOpen { return dialogBusy() }
        guard let presenter = topViewController() else { return noPresenter() }
        let controller = EKEventEditViewController()
        controller.eventStore = store
        controller.event = event
        return await presentEdit(controller, from: presenter)
    }

    func openEvent(_ payloadJson: String) async -> String {
        guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
        guard let id = body["event_id"] as? String, !id.isEmpty else { return envelope(error: "invalid_payload", message: "Event Id is required") }
        if let denied = requireFullCalendar() { return denied }
        let instance = dateValue(body["instance_start_date"])
        guard let event = event(id: id, instance: instance) else {
            return envelope(error: "not_found", message: "Event with id \(id) could not be found")
        }
        if dialogOpen { return dialogBusy() }
        guard let presenter = topViewController() else { return noPresenter() }
        let controller = EKEventViewController()
        controller.event = event
        controller.allowsEditing = body["allows_editing"] as? Bool ?? false
        controller.allowsCalendarPreview = body["allows_calendar_preview"] as? Bool ?? false
        return await withCheckedContinuation { continuation in
            let session = ViewSession()
            session.done = { action in
                self.dialogOpen = false
                self.viewSession = nil
                continuation.resume(returning: envelope(ok: ["action": viewAction(action)]))
            }
            self.viewSession = session
            self.dialogOpen = true
            controller.delegate = session
            presenter.present(UINavigationController(rootViewController: controller), animated: false)
        }
    }

    func presentPicker() async -> String {
        if let denied = requireFullCalendar() { return denied }
        if dialogOpen { return dialogBusy() }
        guard let presenter = topViewController() else { return noPresenter() }
        let chooser = EKCalendarChooser(selectionStyle: .single, displayStyle: .allCalendars, entityType: .event, eventStore: store)
        return await withCheckedContinuation { continuation in
            let session = PickerSession()
            session.done = { calendar in
                self.dialogOpen = false
                self.pickerSession = nil
                if let calendar {
                    continuation.resume(returning: envelope(ok: self.calendarJson(calendar, entity: "event")))
                } else {
                    continuation.resume(returning: envelope(ok: NSNull()))
                }
            }
            self.pickerSession = session
            self.dialogOpen = true
            chooser.delegate = session
            presenter.present(UINavigationController(rootViewController: chooser), animated: false)
        }
    }

    private func presentEdit(_ controller: EKEventEditViewController, from presenter: UIViewController) async -> String {
        await withCheckedContinuation { continuation in
            let session = EditSession()
            session.done = { action, event in
                self.dialogOpen = false
                self.editSession = nil
                continuation.resume(returning: self.editResult(action, event))
            }
            self.editSession = session
            self.dialogOpen = true
            controller.editViewDelegate = session
            presenter.present(controller, animated: false)
        }
    }

    private func editResult(_ action: EKEventEditViewAction, _ event: EKEvent?) -> String {
        let name: String
        switch action {
        case .saved: name = "saved"
        case .deleted: name = "deleted"
        case .canceled: name = "canceled"
        @unknown default: name = "canceled"
        }
        var data: [String: Any] = ["action": name]
        if action == .saved, let id = event?.eventIdentifier {
            data["id"] = id
        } else {
            data["id"] = NSNull()
        }
        return envelope(ok: data)
    }

    private func event(id: String, instance: Date?) -> EKEvent? {
        guard let first = store.calendarItem(withIdentifier: id) as? EKEvent else { return nil }
        guard let instance else { return first }
        if first.startDate == instance { return first }
        let end = instance.addingTimeInterval(2_592_000)
        let matches = store.events(matching: store.predicateForEvents(withStart: instance, end: end, calendars: [first.calendar]))
        return matches.first { $0.startDate == instance }
    }

    private func apply(_ body: [String: Any], to event: EKEvent, creating: Bool) -> String? {
        if let title = body["title"] as? String { event.title = title }
        if body.keys.contains("location") {
            event.location = body["location"] as? String
        }
        if body.keys.contains("notes") {
            event.notes = body["notes"] as? String
        }
        if let url = body["url"] as? String { event.url = URL(string: url) }
        if body["url"] is NSNull { event.url = nil }
        if let allDay = body["all_day"] as? Bool { event.isAllDay = allDay }
        if let availability = body["availability"] as? String {
            guard let value = availabilityValue(availability) else {
                return envelope(error: "invalid_payload", message: "`\(availability)` is not a valid availability")
            }
            event.availability = value
        }
        if let zone = body["time_zone"] as? String {
            guard let timeZone = TimeZone(identifier: zone) else {
                return envelope(error: "invalid_payload", message: "Invalid time zone: \(zone)")
            }
            event.timeZone = timeZone
        }
        if body["time_zone"] is NSNull { event.timeZone = nil }
        if !creating {
            if let start = dateValue(body["start_date"]) { event.startDate = start }
            if let end = dateValue(body["end_date"]) { event.endDate = end }
        }
        if let alarms = body["alarms"] as? [[String: Any]] {
            event.alarms = alarms.compactMap { alarm($0, start: event.startDate) }
        }
        if body["alarms"] is NSNull { event.alarms = [] }
        if let rule = body["recurrence_rule"] as? [String: Any] {
            guard let parsed = recurrence(rule) else { return envelope(error: "invalid_payload", message: "Invalid recurrence rule") }
            event.recurrenceRules = [parsed]
        }
        if body["recurrence_rule"] is NSNull { event.recurrenceRules = nil }
        return nil
    }

    private func applyReminder(_ body: [String: Any], to reminder: EKReminder) -> String? {
        if let title = body["title"] as? String { reminder.title = title }
        if body.keys.contains("location") { reminder.location = body["location"] as? String }
        if body.keys.contains("notes") { reminder.notes = body["notes"] as? String }
        if let url = body["url"] as? String { reminder.url = URL(string: url) }
        if body["url"] is NSNull { reminder.url = nil }
        if let zone = body["time_zone"] as? String, TimeZone(identifier: zone) == nil {
            return envelope(error: "invalid_payload", message: "Invalid time zone: \(zone)")
        }
        let zone = (body["time_zone"] as? String).flatMap { TimeZone(identifier: $0) } ?? .current
        if let start = dateValue(body["start_date"]) {
            reminder.startDateComponents = Foundation.Calendar.current.dateComponents(in: zone, from: start)
        }
        if let due = dateValue(body["due_date"]) {
            reminder.dueDateComponents = Foundation.Calendar.current.dateComponents(in: zone, from: due)
        }
        if let completed = body["completed"] as? Bool { reminder.isCompleted = completed }
        if let completion = dateValue(body["completion_date"]) {
            reminder.completionDate = completion
            reminder.isCompleted = true
        }
        if body["completion_date"] is NSNull { reminder.completionDate = nil }
        if let alarms = body["alarms"] as? [[String: Any]] {
            let start = dateValue(body["due_date"]) ?? dateValue(body["start_date"]) ?? Date()
            reminder.alarms = alarms.compactMap { alarm($0, start: start) }
        }
        if body["alarms"] is NSNull { reminder.alarms = [] }
        if let rule = body["recurrence_rule"] as? [String: Any] {
            guard let parsed = recurrence(rule) else { return envelope(error: "invalid_payload", message: "Invalid recurrence rule") }
            reminder.recurrenceRules = [parsed]
        }
        if body["recurrence_rule"] is NSNull { reminder.recurrenceRules = nil }
        return nil
    }

    private func fetchReminders(calendars: [EKCalendar], status: String?, start: Date?, end: Date?) async -> [EKReminder] {
        let predicate: NSPredicate
        if status == "completed" {
            predicate = store.predicateForCompletedReminders(withCompletionDateStarting: start, ending: end, calendars: calendars)
        } else if status == "incomplete" {
            predicate = store.predicateForIncompleteReminders(withDueDateStarting: start, ending: end, calendars: calendars)
        } else {
            predicate = store.predicateForReminders(in: calendars)
        }
        let rows: [EKReminder] = await withCheckedContinuation { continuation in
            store.fetchReminders(matching: predicate) { reminders in
                continuation.resume(returning: reminders ?? [])
            }
        }
        guard status == nil, start != nil || end != nil else { return rows }
        return rows.filter { reminder in
            let due = reminder.dueDateComponents.flatMap { Foundation.Calendar.current.date(from: $0) }
            let begin = reminder.startDateComponents.flatMap { Foundation.Calendar.current.date(from: $0) } ?? due
            let finish = due ?? begin
            if let start, let finish, finish < start { return false }
            if let end, let begin, begin > end { return false }
            return true
        }
    }

    private func resolveSource(_ body: [String: Any]) -> EKSource? {
        if let id = body["source_id"] as? String, let source = store.source(withIdentifier: id) { return source }
        if let source = body["source"] as? [String: Any], let id = source["id"] as? String, let found = store.source(withIdentifier: id) {
            return found
        }
        return store.defaultCalendarForNewEvents?.source
            ?? store.sources.first { $0.sourceType == .local }
            ?? store.sources.first
    }

    private enum Access { case none, writeOnly, full }

    private func eventAccess() -> Access {
        switch EKEventStore.authorizationStatus(for: .event) {
        case .fullAccess: return .full
        case .writeOnly: return .writeOnly
        default: return .none
        }
    }

    private func requireFullCalendar() -> String? {
        switch eventAccess() {
        case .full: return nil
        default: return permissionDenied("calendar")
        }
    }

    private func requireReminders() -> String? {
        switch EKEventStore.authorizationStatus(for: .reminder) {
        case .fullAccess: return nil
        default: return permissionDenied("reminders")
        }
    }

    private func permissionDenied(_ kind: String) -> String {
        envelope(error: "permission_denied", message: "\(kind) permission is required to do this operation")
    }

    private func permissionResponse(writeOnly: Bool) -> String {
        let status = EKEventStore.authorizationStatus(for: .event)
        let granted: Bool
        let name: String
        let canAsk: Bool
        switch status {
        case .fullAccess:
            granted = true
            name = "granted"
            canAsk = true
        case .writeOnly:
            granted = writeOnly
            name = writeOnly ? "granted" : "denied"
            canAsk = !writeOnly
        case .notDetermined:
            granted = false
            name = "undetermined"
            canAsk = true
        default:
            granted = false
            name = "denied"
            canAsk = false
        }
        return envelope(ok: ["can_ask_again": canAsk, "expires": "never", "granted": granted, "status": name])
    }

    private func reminderResponse() -> String {
        let status = EKEventStore.authorizationStatus(for: .reminder)
        let granted = status == .fullAccess
        let name: String
        let canAsk: Bool
        switch status {
        case .fullAccess:
            name = "granted"
            canAsk = true
        case .notDetermined:
            name = "undetermined"
            canAsk = true
        default:
            name = "denied"
            canAsk = false
        }
        return envelope(ok: ["can_ask_again": canAsk, "expires": "never", "granted": granted, "status": name])
    }

    private func calendarJson(_ calendar: EKCalendar, entity: String) -> [String: Any] {
        var row: [String: Any] = [
            "id": calendar.calendarIdentifier,
            "title": calendar.title,
            "source": sourceJson(calendar.source),
            "allows_modifications": calendar.allowsContentModifications,
            "allowed_availabilities": availabilities(calendar),
            "entity_type": entity,
            "calendar_type": calendarType(calendar.type),
        ]
        row["source_id"] = calendar.source.sourceIdentifier
        if let color = calendar.cgColor, let hex = hexColor(color) { row["color"] = hex }
        return row
    }

    private func sourceJson(_ source: EKSource) -> [String: Any] {
        [
            "id": source.sourceIdentifier,
            "name": source.title,
            "source_type": sourceType(source.sourceType),
        ]
    }

    private func eventJson(_ event: EKEvent) -> [String: Any] {
        var row: [String: Any] = [
            "id": event.eventIdentifier ?? event.calendarItemIdentifier,
            "calendar_id": event.calendar.calendarIdentifier,
            "title": event.title ?? "",
            "notes": event.notes ?? "",
            "alarms": (event.alarms ?? []).map { alarmJson($0) },
            "start_date": formatDate(event.startDate, allDay: event.isAllDay),
            "end_date": formatDate(event.endDate, allDay: event.isAllDay),
            "all_day": event.isAllDay,
            "availability": availabilityName(event.availability),
            "status": eventStatus(event.status),
        ]
        if let location = event.location { row["location"] = location }
        if let zone = event.timeZone?.identifier { row["time_zone"] = zone }
        if let url = event.url?.absoluteString { row["url"] = url }
        if let rules = event.recurrenceRules, let first = rules.first, let rule = ruleJson(first) { row["recurrence_rule"] = rule }
        if let created = event.creationDate { row["creation_date"] = iso(created) }
        if let modified = event.lastModifiedDate { row["last_modified_date"] = iso(modified) }
        row["is_detached"] = event.isDetached
        if event.isDetached {
            row["original_start_date"] = iso(event.startDate)
        }
        if let organizer = event.organizer { row["organizer"] = attendeeJson(organizer) }
        return row
    }

    private func reminderJson(_ reminder: EKReminder) -> [String: Any] {
        var row: [String: Any] = [
            "id": reminder.calendarItemIdentifier,
            "calendar_id": reminder.calendar.calendarIdentifier,
            "title": reminder.title ?? "",
            "completed": reminder.isCompleted,
        ]
        if let location = reminder.location { row["location"] = location }
        if let notes = reminder.notes { row["notes"] = notes }
        if let url = reminder.url?.absoluteString { row["url"] = url }
        if let start = reminder.startDateComponents.flatMap({ Foundation.Calendar.current.date(from: $0) }) {
            row["start_date"] = iso(start)
        }
        if let due = reminder.dueDateComponents.flatMap({ Foundation.Calendar.current.date(from: $0) }) {
            row["due_date"] = iso(due)
        }
        if let completion = reminder.completionDate { row["completion_date"] = iso(completion) }
        if let created = reminder.creationDate { row["creation_date"] = iso(created) }
        if let modified = reminder.lastModifiedDate { row["last_modified_date"] = iso(modified) }
        if let zone = reminder.timeZone?.identifier { row["time_zone"] = zone }
        row["alarms"] = (reminder.alarms ?? []).map { alarmJson($0) }
        if let rules = reminder.recurrenceRules, let first = rules.first, let rule = ruleJson(first) {
            row["recurrence_rule"] = rule
        }
        return row
    }

    private func attendeeJson(_ person: EKParticipant) -> [String: Any] {
        var row: [String: Any] = [
            "name": person.name ?? "",
            "role": roleName(person.participantRole),
            "status": participantStatus(person.participantStatus),
            "attendee_type": participantType(person.participantType),
            "is_current_user": person.isCurrentUser,
        ]
        let url = person.url.absoluteString
        if !url.isEmpty { row["url"] = url }
        return row
    }

    private func alarmJson(_ alarm: EKAlarm) -> [String: Any] {
        var row: [String: Any] = [:]
        if let absolute = alarm.absoluteDate { row["absolute_date"] = iso(absolute) }
        else { row["relative_offset"] = Int(alarm.relativeOffset / 60) }
        if let location = alarm.structuredLocation {
            var place: [String: Any] = [:]
            if let title = location.title { place["title"] = title }
            place["radius"] = location.radius
            if location.geoLocation != nil {
                place["coords"] = [
                    "latitude": location.geoLocation?.coordinate.latitude ?? 0,
                    "longitude": location.geoLocation?.coordinate.longitude ?? 0,
                ]
            }
            row["structured_location"] = place
        }
        return row
    }

    private func alarm(_ body: [String: Any], start: Date) -> EKAlarm? {
        if let absolute = body["absolute_date"] as? String, let date = parseDate(absolute) {
            return EKAlarm(absoluteDate: date)
        }
        if let minutes = body["relative_offset"] as? Int {
            return EKAlarm(relativeOffset: TimeInterval(minutes * 60))
        }
        if let minutes = body["relative_offset"] as? Double {
            return EKAlarm(relativeOffset: minutes * 60)
        }
        _ = start
        return nil
    }

    private func recurrence(_ body: [String: Any]) -> EKRecurrenceRule? {
        guard let name = body["frequency"] as? String, let frequency = frequency(name) else { return nil }
        let interval = body["interval"] as? Int ?? 1
        let days = (body["days_of_the_week"] as? [[String: Any]])?.compactMap { row -> EKRecurrenceDayOfWeek? in
            guard let raw = row["day_of_the_week"] as? Int, let weekday = EKWeekday(rawValue: raw) else { return nil }
            let week = row["week_number"] as? Int ?? 0
            return EKRecurrenceDayOfWeek(dayOfTheWeek: weekday, weekNumber: week)
        }
        let end: EKRecurrenceEnd?
        if let count = body["occurrence"] as? Int, count > 0 {
            end = EKRecurrenceEnd(occurrenceCount: count)
        } else if let text = body["end_date"] as? String, let date = parseDate(text) {
            end = EKRecurrenceEnd(end: date)
        } else {
            end = nil
        }
        return EKRecurrenceRule(
            recurrenceWith: frequency,
            interval: interval,
            daysOfTheWeek: days,
            daysOfTheMonth: numbers(body["days_of_the_month"]),
            monthsOfTheYear: numbers(body["months_of_the_year"]),
            weeksOfTheYear: numbers(body["weeks_of_the_year"]),
            daysOfTheYear: numbers(body["days_of_the_year"]),
            setPositions: numbers(body["set_positions"]),
            end: end
        )
    }

    private func ruleJson(_ rule: EKRecurrenceRule) -> [String: Any]? {
        var row: [String: Any] = ["frequency": frequencyName(rule.frequency), "interval": rule.interval]
        if let end = rule.recurrenceEnd {
            if end.occurrenceCount > 0 { row["occurrence"] = end.occurrenceCount }
            else if let date = end.endDate { row["end_date"] = iso(date) }
        }
        if let days = rule.daysOfTheWeek, !days.isEmpty {
            row["days_of_the_week"] = days.map { day -> [String: Any] in
                var item: [String: Any] = ["day_of_the_week": day.dayOfTheWeek.rawValue]
                if day.weekNumber != 0 { item["week_number"] = day.weekNumber }
                return item
            }
        }
        if let values = rule.daysOfTheMonth, !values.isEmpty { row["days_of_the_month"] = values }
        if let values = rule.daysOfTheYear, !values.isEmpty { row["days_of_the_year"] = values }
        if let values = rule.weeksOfTheYear, !values.isEmpty { row["weeks_of_the_year"] = values }
        if let values = rule.monthsOfTheYear, !values.isEmpty { row["months_of_the_year"] = values }
        if let values = rule.setPositions, !values.isEmpty { row["set_positions"] = values }
        return row
    }

    private func numbers(_ value: Any?) -> [NSNumber]? {
        guard let values = value as? [Int], !values.isEmpty else { return nil }
        return values.map { NSNumber(value: $0) }
    }

    private func availabilities(_ calendar: EKCalendar) -> [String] {
        var names: [String] = []
        let mask = calendar.supportedEventAvailabilities
        if mask.contains(.busy) { names.append("busy") }
        if mask.contains(.free) { names.append("free") }
        if mask.contains(.tentative) { names.append("tentative") }
        if mask.contains(.unavailable) { names.append("unavailable") }
        return names
    }

    private func entityType(_ calendar: EKCalendar) -> String {
        calendar.allowedEntityTypes.contains(EKEntityMask.reminder) && calendar.allowedEntityTypes.isDisjoint(with: EKEntityMask.event) ? "reminder" : "event"
    }

    private func dialogBusy() -> String {
        envelope(error: "not_allowed", message: "Different calendar dialog is already being presented. Await its result before presenting another.")
    }

    private func noPresenter() -> String {
        envelope(error: "not_allowed", message: "No view controller to present the calendar dialog")
    }

    private func topViewController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
        var top = scene?.keyWindow?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        return top
    }
}

private final class EditSession: NSObject, EKEventEditViewDelegate {
    var done: ((EKEventEditViewAction, EKEvent?) -> Void)?
    func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
        let event = controller.event
        controller.dismiss(animated: false) { self.done?(action, event) }
    }
}

private final class ViewSession: NSObject, EKEventViewDelegate {
    var done: ((EKEventViewAction) -> Void)?
    func eventViewController(_ controller: EKEventViewController, didCompleteWith action: EKEventViewAction) {
        controller.dismiss(animated: false) { self.done?(action) }
    }
}

private final class PickerSession: NSObject, EKCalendarChooserDelegate {
    var done: ((EKCalendar?) -> Void)?
    func calendarChooserDidFinish(_ calendarChooser: EKCalendarChooser) {
        let calendar = calendarChooser.selectedCalendars.first
        calendarChooser.dismiss(animated: false) { self.done?(calendar) }
    }

    func calendarChooserDidCancel(_ calendarChooser: EKCalendarChooser) {
        calendarChooser.dismiss(animated: false) { self.done?(nil) }
    }
}

private func payload(_ raw: String) -> [String: Any]? {
    guard let data = raw.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
    return object
}

private func stringId(_ raw: String, key: String, missing: String) -> String? {
    guard let body = payload(raw), let id = body[key] as? String, !id.isEmpty else { return nil }
    _ = missing
    return id
}

private func idError(_ raw: String, _ key: String, _ missing: String) -> String {
    guard payload(raw) != nil else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
    _ = key
    return envelope(error: "invalid_payload", message: missing)
}

private func dateValue(_ value: Any?) -> Date? {
    guard let text = value as? String else { return nil }
    return parseDate(text)
}

private func parseDate(_ value: String) -> Date? {
    if value.count == 10 {
        let formatter = DateFormatter()
        formatter.calendar = Foundation.Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.date(from: value)
    }
    let fractional = ISO8601DateFormatter()
    fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let date = fractional.date(from: value) { return date }
    let plain = ISO8601DateFormatter()
    plain.formatOptions = [.withInternetDateTime]
    return plain.date(from: value)
}

private func iso(_ date: Date) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    formatter.timeZone = TimeZone(secondsFromGMT: 0)
    return formatter.string(from: date)
}

private func formatDate(_ date: Date, allDay: Bool) -> String {
    guard allDay else { return iso(date) }
    let formatter = DateFormatter()
    formatter.calendar = Foundation.Calendar(identifier: .gregorian)
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(secondsFromGMT: 0)
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: date)
}

private func cgColor(_ hex: String) -> CGColor? {
    var text = hex
    if text.hasPrefix("#") { text.removeFirst() }
    guard let value = UInt64(text, radix: 16) else { return nil }
    let red: CGFloat
    let green: CGFloat
    let blue: CGFloat
    if text.count == 6 {
        red = CGFloat((value >> 16) & 0xFF) / 255
        green = CGFloat((value >> 8) & 0xFF) / 255
        blue = CGFloat(value & 0xFF) / 255
    } else {
        return nil
    }
    return UIColor(red: red, green: green, blue: blue, alpha: 1).cgColor
}

private func hexColor(_ color: CGColor) -> String? {
    guard let converted = color.converted(to: CGColorSpaceCreateDeviceRGB(), intent: .defaultIntent, options: nil),
          let comps = converted.components, comps.count >= 3 else { return nil }
    let red = Int((comps[0] * 255).rounded())
    let green = Int((comps[1] * 255).rounded())
    let blue = Int((comps[2] * 255).rounded())
    return String(format: "#%02X%02X%02X", red, green, blue)
}

private func availabilityValue(_ name: String) -> EKEventAvailability? {
    switch name {
    case "busy": return .busy
    case "free": return .free
    case "tentative": return .tentative
    case "unavailable": return .unavailable
    case "notSupported": return .notSupported
    default: return nil
    }
}

private func availabilityName(_ value: EKEventAvailability) -> String {
    switch value {
    case .free: return "free"
    case .tentative: return "tentative"
    case .unavailable: return "unavailable"
    case .notSupported: return "notSupported"
    default: return "busy"
    }
}

private func eventStatus(_ value: EKEventStatus) -> String {
    switch value {
    case .confirmed: return "confirmed"
    case .tentative: return "tentative"
    case .canceled: return "canceled"
    default: return "none"
    }
}

private func frequency(_ name: String) -> EKRecurrenceFrequency? {
    switch name {
    case "daily": return .daily
    case "weekly": return .weekly
    case "monthly": return .monthly
    case "yearly": return .yearly
    default: return nil
    }
}

private func frequencyName(_ value: EKRecurrenceFrequency) -> String {
    switch value {
    case .daily: return "daily"
    case .weekly: return "weekly"
    case .monthly: return "monthly"
    case .yearly: return "yearly"
    @unknown default: return "daily"
    }
}

private func sourceType(_ value: EKSourceType) -> String {
    switch value {
    case .local: return "local"
    case .exchange: return "exchange"
    case .calDAV: return "caldav"
    case .mobileMe: return "mobileme"
    case .subscribed: return "subscribed"
    case .birthdays: return "birthdays"
    @unknown default: return "local"
    }
}

private func calendarType(_ value: EKCalendarType) -> String {
    switch value {
    case .local: return "local"
    case .calDAV: return "caldav"
    case .exchange: return "exchange"
    case .subscription: return "subscribed"
    case .birthday: return "birthdays"
    @unknown default: return "unknown"
    }
}

private func roleName(_ value: EKParticipantRole) -> String {
    switch value {
    case .required: return "required"
    case .optional: return "optional"
    case .chair: return "chair"
    case .nonParticipant: return "nonParticipant"
    default: return "unknown"
    }
}

private func participantStatus(_ value: EKParticipantStatus) -> String {
    switch value {
    case .pending: return "pending"
    case .accepted: return "accepted"
    case .declined: return "declined"
    case .tentative: return "tentative"
    case .delegated: return "delegated"
    case .completed: return "completed"
    case .inProcess: return "inProcess"
    default: return "unknown"
    }
}

private func participantType(_ value: EKParticipantType) -> String {
    switch value {
    case .person: return "person"
    case .room: return "room"
    case .resource: return "resource"
    case .group: return "group"
    default: return "unknown"
    }
}

private func viewAction(_ action: EKEventViewAction) -> String {
    switch action {
    case .done: return "done"
    case .responded: return "responded"
    case .deleted: return "deleted"
    @unknown default: return "done"
    }
}

func envelope(ok value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode calendar"}"#
}

func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode calendar error"}"#
}
