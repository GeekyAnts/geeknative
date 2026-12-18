/**
 * Host plugin for `geeknative_widgets`. One function, same JSON envelope as a native module.
 * Safe to call during server rendering: there is no widget surface, so every call returns an error.
 * A browser cannot show a device home screen widget, Live Activity, or native custom notification.
 * @param {string} method
 * @param {string} _payloadJson
 * @returns {Promise<string>}
 */
export async function widgetsPlugin(method, _payloadJson) {
  try {
    return dispatch(method)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'widgets failed'
    return err('internal', message)
  }
}

const METHODS = new Set([
  'create_widget',
  'reload',
  'reload_all',
  'update_snapshot',
  'get_snapshot',
  'update_timeline',
  'get_timeline',
  'get_placed_widgets',
  'is_pin_widget_supported',
  'request_pin_widget',
  'take_user_interactions',
  'set_configuration_parameter_enum',
  'widgets_directory',
  'create_live_activity',
  'are_activities_enabled',
  'start',
  'get_instances',
  'update',
  'end',
  'get_id',
  'get_push_token',
  'create_custom_notification',
  'post',
  'get',
  'get_active',
  'get_props',
  'update_notification',
  'cancel',
  'cancel_all',
])

/** @param {string} method */
function dispatch(method) {
  // Touching window or navigator only through typeof keeps server rendering from throwing.
  const hasWindow = typeof window !== 'undefined'
  const hasNavigator = typeof navigator !== 'undefined'
  void hasWindow
  void hasNavigator
  if (!METHODS.has(method)) return err('method_not_found', `Unknown widgets method '${method}'`)
  return err('unavailable', `Widgets are not available in the browser`)
}

/** @param {string} code @param {string} message */
function err(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
