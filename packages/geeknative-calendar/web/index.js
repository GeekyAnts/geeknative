/**
 * Host plugin for `geeknative_calendar`. One function, same JSON envelope as a native module.
 * The browser has no device calendar, matching expo-calendar on web.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function calendarPlugin(method, payloadJson) {
  switch (method) {
    case 'get_calendar_permissions':
    case 'request_calendar_permissions':
    case 'get_reminders_permissions':
    case 'request_reminders_permissions':
    case 'get_calendars':
    case 'create_calendar':
    case 'get_default_calendar_sync':
    case 'present_picker':
    case 'get_sources_sync':
      return unavailable()
    case 'get_calendar':
    case 'update_calendar':
    case 'delete_calendar':
      return requireId(payloadJson, 'id', 'CalendarId is required')
    case 'list_events':
      return requireRange(payloadJson, null)
    case 'list_calendar_events':
      return requireRange(payloadJson, 'calendar_id')
    case 'get_event':
    case 'delete_event':
    case 'get_occurrence_sync':
      return requireId(payloadJson, 'id', 'Event Id is required')
    case 'create_event':
      return requireCreateEvent(payloadJson)
    case 'update_event':
      return requireId(payloadJson, 'id', 'Event Id is required')
    case 'get_attendees':
    case 'create_attendee':
    case 'get_extended_properties':
    case 'set_extended_property':
    case 'delete_extended_property':
      return requireId(payloadJson, 'event_id', 'Event Id is required')
    case 'update_attendee':
    case 'delete_attendee':
      return requireId(payloadJson, 'id', 'Missing parameter: id')
    case 'add_event_with_form':
      return requireId(payloadJson, 'calendar_id', 'CalendarId is required')
    case 'edit_event_in_calendar':
    case 'open_event_in_calendar':
      return requireId(payloadJson, 'event_id', 'Event Id is required')
    case 'list_reminders':
    case 'create_reminder':
      return requireId(payloadJson, 'calendar_id', 'CalendarId is required')
    case 'get_reminder':
    case 'update_reminder':
    case 'delete_reminder':
      return requireId(payloadJson, 'id', 'Missing parameter: id')
    default:
      return fail('method_not_found', `Unknown calendar method '${method}'`)
  }
}

const DATE_MESSAGE =
  "JSON String could not be interpreted as a date. Expected format: YYYY-MM-DD'T'HH:mm:ss.sssZ"

function unavailable() {
  if (!hasNavigator()) {
    return fail('unavailable', 'Calendar is not available')
  }
  return fail('unavailable', 'Calendar is not available')
}

function hasNavigator() {
  const nav = globalThis.navigator
  return nav != null && typeof nav === 'object'
}

function requireId(payloadJson, key, message) {
  const body = readPayload(payloadJson)
  if (body == null) return fail('invalid_payload', 'payload is not JSON')
  const id = body[key]
  if (typeof id !== 'string' || id.length === 0) return fail('invalid_payload', message)
  return unavailable()
}

function requireRange(payloadJson, calendarKey) {
  const body = readPayload(payloadJson)
  if (body == null) return fail('invalid_payload', 'payload is not JSON')
  if (calendarKey) {
    const id = body[calendarKey]
    if (typeof id !== 'string' || id.length === 0) return fail('invalid_payload', 'CalendarId is required')
  }
  if (!Array.isArray(body.calendar_ids) && calendarKey == null) {
    return fail('invalid_payload', 'Missing parameter: calendar_ids')
  }
  if (!isIsoDate(body.start_date) || !isIsoDate(body.end_date)) return fail('invalid_payload', DATE_MESSAGE)
  return unavailable()
}

function requireCreateEvent(payloadJson) {
  const body = readPayload(payloadJson)
  if (body == null) return fail('invalid_payload', 'payload is not JSON')
  if (typeof body.calendar_id !== 'string' || body.calendar_id.length === 0) {
    return fail('invalid_payload', 'CalendarId is required')
  }
  if (body.start_date == null) return fail('invalid_payload', 'Missing parameter: start_date')
  if (body.end_date == null) return fail('invalid_payload', 'Missing parameter: end_date')
  if (!isIsoDate(body.start_date) || !isIsoDate(body.end_date)) return fail('invalid_payload', DATE_MESSAGE)
  return unavailable()
}

function readPayload(payloadJson) {
  if (payloadJson == null || payloadJson === '') return {}
  try {
    const value = JSON.parse(payloadJson)
    if (value == null || typeof value !== 'object' || Array.isArray(value)) return null
    return value
  } catch {
    return null
  }
}

function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(T.+)?$/.test(value) && (value.length === 10 || value.length >= 20)
}

function fail(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
