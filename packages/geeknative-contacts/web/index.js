/**
 * Host plugin for `geeknative_contacts`. One function, same JSON envelope as a native module.
 * The browser has no device address book, matching expo-contacts where the web API cannot read or write contacts.
 * @param {string} method
 * @param {string} payloadJson
 * @returns {Promise<string>}
 */
export async function contactsPlugin(method, payloadJson) {
  switch (method) {
    case 'get_permissions':
    case 'request_permissions':
    case 'is_available':
    case 'get_all':
    case 'get_all_details':
    case 'get_count':
    case 'has_any':
    case 'present_access_picker':
    case 'present_create_form':
    case 'present_picker':
    case 'get_containers':
    case 'get_default_container':
    case 'create_group':
    case 'get_groups':
      return unavailable()
    case 'create':
      return requireObject(payloadJson)
    case 'delete':
    case 'get_details':
    case 'patch':
    case 'update':
    case 'edit_with_form':
    case 'get_given_name':
    case 'set_given_name':
    case 'get_family_name':
    case 'set_family_name':
    case 'get_middle_name':
    case 'set_middle_name':
    case 'get_full_name':
    case 'get_nickname':
    case 'set_nickname':
    case 'get_prefix':
    case 'set_prefix':
    case 'get_suffix':
    case 'set_suffix':
    case 'get_phonetic_given_name':
    case 'set_phonetic_given_name':
    case 'get_phonetic_family_name':
    case 'set_phonetic_family_name':
    case 'get_phonetic_middle_name':
    case 'set_phonetic_middle_name':
    case 'get_phonetic_company_name':
    case 'set_phonetic_company_name':
    case 'get_company':
    case 'set_company':
    case 'get_job_title':
    case 'set_job_title':
    case 'get_department':
    case 'set_department':
    case 'get_birthday':
    case 'set_birthday':
    case 'get_non_gregorian_birthday':
    case 'set_non_gregorian_birthday':
    case 'get_maiden_name':
    case 'set_maiden_name':
    case 'get_note':
    case 'set_note':
    case 'get_is_favourite':
    case 'set_is_favourite':
    case 'get_image':
    case 'set_image':
    case 'get_thumbnail':
    case 'get_phones':
    case 'add_phone':
    case 'update_phone':
    case 'delete_phone':
    case 'get_emails':
    case 'add_email':
    case 'update_email':
    case 'delete_email':
    case 'get_addresses':
    case 'add_address':
    case 'update_address':
    case 'delete_address':
    case 'get_dates':
    case 'add_date':
    case 'update_date':
    case 'delete_date':
    case 'get_extra_names':
    case 'add_extra_name':
    case 'update_extra_name':
    case 'delete_extra_name':
    case 'get_im_addresses':
    case 'add_im_address':
    case 'update_im_address':
    case 'delete_im_address':
    case 'get_relations':
    case 'add_relation':
    case 'update_relation':
    case 'delete_relation':
    case 'get_social_profiles':
    case 'add_social_profile':
    case 'update_social_profile':
    case 'delete_social_profile':
    case 'get_url_addresses':
    case 'add_url_address':
    case 'update_url_address':
    case 'delete_url_address':
    case 'get_container_name':
    case 'get_container_type':
    case 'get_container_contacts':
    case 'get_container_groups':
    case 'delete_group':
    case 'get_group_name':
    case 'set_group_name':
    case 'get_group_contacts':
    case 'add_contact_to_group':
    case 'remove_contact_from_group':
      return requireId(payloadJson)
    default:
      return fail('method_not_found', `Unknown contacts method '${method}'`)
  }
}

function unavailable() {
  if (!hasNavigator()) return fail('unavailable', 'Contacts are not available')
  return fail('unavailable', 'Contacts are not available')
}

function hasNavigator() {
  const nav = globalThis.navigator
  return nav != null && typeof nav === 'object'
}

function requireObject(payloadJson) {
  const body = readPayload(payloadJson)
  if (body == null) return fail('invalid_payload', 'payload is not JSON')
  return unavailable()
}

function requireId(payloadJson) {
  const body = readPayload(payloadJson)
  if (body == null) return fail('invalid_payload', 'payload is not JSON')
  if (typeof body.id !== 'string' || body.id.length === 0) {
    return fail('invalid_payload', 'Contact id is required')
  }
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

function fail(code, message) {
  return JSON.stringify({ ok: false, code, message })
}
