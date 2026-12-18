import Contacts
import Foundation

/// Host plugin for `geeknative_contacts`. One `invoke` entry, same JSON envelope as a native module.
public enum ContactsPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "get_permissions":
            return envelope(ok: permissionJson())
        case "request_permissions":
            return await requestPermissions()
        case "is_available":
            if #available(iOS 18, *) { return envelope(ok: true) }
            return envelope(ok: false)
        case "create":
            return mutate(payloadJson) { store, body in try createContact(store, body) }
        case "delete":
            return mutate(payloadJson) { store, body in
                guard let id = requireId(body) else { return envelope(error: "invalid_payload", message: "Contact id is required") }
                return try deleteContact(store, id)
            }
        case "get_all":
            return read(payloadJson) { store, body in try listContacts(store, body, details: false) }
        case "get_all_details":
            return read(payloadJson) { store, body in try listContacts(store, body, details: true) }
        case "get_count":
            return read(payloadJson) { store, body in try countContacts(store, body) }
        case "has_any":
            return read(payloadJson) { store, _ in
                let rows = try fetch(store, keys: [CNContactIdentifierKey as CNKeyDescriptor], predicate: nil)
                return envelope(ok: !rows.isEmpty)
            }
        case "get_details":
            return read(payloadJson) { store, body in
                guard let id = requireId(body) else { return envelope(error: "invalid_payload", message: "Contact id is required") }
                return try oneContact(store, id, fields: body["fields"] as? [String])
            }
        case "patch":
            return mutate(payloadJson) { store, body in try patchContact(store, body, replace: false) }
        case "update":
            return mutate(payloadJson) { store, body in try patchContact(store, body, replace: true) }
        case "present_access_picker":
            return envelope(error: "not_allowed", message: "No view controller to present the contact access picker")
        case "present_create_form", "present_picker", "edit_with_form":
            if method != "present_picker" {
                guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
                if method == "edit_with_form", requireId(body) == nil {
                    return envelope(error: "invalid_payload", message: "Contact id is required")
                }
            } else if payload(payloadJson) == nil {
                return envelope(error: "invalid_payload", message: "payload is not JSON")
            }
            return envelope(error: "not_allowed", message: "No view controller to present the contact form")
        case "get_containers":
            return read(payloadJson) { store, _ in
                let rows = try store.containers(matching: nil).map { ["id": $0.identifier] }
                return envelope(ok: rows)
            }
        case "get_default_container":
            return read(payloadJson) { store, _ in
                let id = store.defaultContainerIdentifier()
                if id.isEmpty {
                    return envelope(error: "not_found", message: "The default container could not be found")
                }
                return envelope(ok: ["id": id])
            }
        case "get_container_name":
            return read(payloadJson) { store, body in try containerField(store, body, name: true) }
        case "get_container_type":
            return read(payloadJson) { store, body in try containerField(store, body, name: false) }
        case "get_container_contacts":
            return read(payloadJson) { store, body in
                guard let id = requireId(body) else { return envelope(error: "invalid_payload", message: "Contact id is required") }
                let predicate = CNContact.predicateForContactsInContainer(withIdentifier: id)
                let rows = try fetch(store, keys: [CNContactIdentifierKey as CNKeyDescriptor], predicate: predicate)
                return envelope(ok: rows.map { ["id": $0.identifier] })
            }
        case "get_container_groups":
            return read(payloadJson) { store, body in
                guard let id = requireId(body) else { return envelope(error: "invalid_payload", message: "Contact id is required") }
                let predicate = CNGroup.predicateForGroupsInContainer(withIdentifier: id)
                let rows = try store.groups(matching: predicate).map { ["id": $0.identifier] }
                return envelope(ok: rows)
            }
        case "create_group":
            return mutate(payloadJson) { store, body in
                let name = body["name"] as? String ?? ""
                if name.isEmpty { return envelope(error: "invalid_payload", message: "Group name is required") }
                let group = CNMutableGroup()
                group.name = name
                let request = CNSaveRequest()
                request.add(group, toContainerWithIdentifier: body["container_id"] as? String)
                try store.execute(request)
                return envelope(ok: ["id": group.identifier])
            }
        case "delete_group":
            return mutate(payloadJson) { store, body in
                guard let id = requireId(body) else { return envelope(error: "invalid_payload", message: "Contact id is required") }
                guard let group = try store.groups(matching: CNGroup.predicateForGroups(withIdentifiers: [id])).first else {
                    return envelope(error: "not_found", message: "Group with id \(id) could not be found")
                }
                let request = CNSaveRequest()
                request.delete(group.mutableCopy() as! CNMutableGroup)
                try store.execute(request)
                return envelope(ok: NSNull())
            }
        case "get_groups":
            return read(payloadJson) { store, body in
                let predicate: NSPredicate?
                if let container = body["container_id"] as? String, !container.isEmpty {
                    predicate = CNGroup.predicateForGroupsInContainer(withIdentifier: container)
                } else {
                    predicate = nil
                }
                let rows = try store.groups(matching: predicate).map { ["id": $0.identifier] }
                return envelope(ok: rows)
            }
        case "get_group_name":
            return read(payloadJson) { store, body in
                guard let group = try findGroup(store, body) else { return missingIdOrGroup(body) }
                return envelope(ok: group.name)
            }
        case "set_group_name":
            return mutate(payloadJson) { store, body in
                guard let group = try findGroup(store, body) else { return missingIdOrGroup(body) }
                let name = body["name"] as? String ?? ""
                if name.isEmpty { return envelope(error: "invalid_payload", message: "Group name is required") }
                let mutable = group.mutableCopy() as! CNMutableGroup
                mutable.name = name
                let request = CNSaveRequest()
                request.update(mutable)
                try store.execute(request)
                return envelope(ok: NSNull())
            }
        case "get_group_contacts":
            return read(payloadJson) { store, body in
                guard let id = requireId(body) else { return envelope(error: "invalid_payload", message: "Contact id is required") }
                let predicate = CNContact.predicateForContactsInGroup(withIdentifier: id)
                let rows = try fetch(store, keys: [CNContactIdentifierKey as CNKeyDescriptor], predicate: predicate)
                return envelope(ok: rows.map { ["id": $0.identifier] })
            }
        case "add_contact_to_group":
            return mutate(payloadJson) { store, body in try membership(store, body, add: true) }
        case "remove_contact_from_group":
            return mutate(payloadJson) { store, body in try membership(store, body, add: false) }
        default:
            if method.hasPrefix("get_") || method.hasPrefix("set_") || method.hasPrefix("add_") || method.hasPrefix("update_") || method.hasPrefix("delete_") {
                return fieldCall(method, payloadJson)
            }
            return envelope(error: "method_not_found", message: "Unknown contacts method '\(method)'")
        }
    }
}

private func fieldCall(_ method: String, _ payloadJson: String) -> String {
    guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
    guard requireId(body) != nil else { return envelope(error: "invalid_payload", message: "Contact id is required") }
    let writing = method.hasPrefix("set_") || method.hasPrefix("add_") || method.hasPrefix("update_") || method.hasPrefix("delete_")
    let run: (CNContactStore, [String: Any]) throws -> String = { store, parsed in
        guard let id = requireId(parsed) else { return envelope(error: "invalid_payload", message: "Contact id is required") }
        return try field(store, method, id, parsed)
    }
    return writing ? mutate(payloadJson, run) : read(payloadJson, run)
}

private func read(_ payloadJson: String, _ run: (CNContactStore, [String: Any]) throws -> String) -> String {
    guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
    guard let access = accessError(writing: false) else {
        return (try? run(CNContactStore(), body)) ?? envelope(error: "not_allowed", message: "Contacts could not be read")
    }
    return access
}

private func mutate(_ payloadJson: String, _ run: (CNContactStore, [String: Any]) throws -> String) -> String {
    guard let body = payload(payloadJson) else { return envelope(error: "invalid_payload", message: "payload is not JSON") }
    guard let access = accessError(writing: true) else {
        do { return try run(CNContactStore(), body) }
        catch { return envelope(error: "not_allowed", message: error.localizedDescription) }
    }
    return access
}

private func accessError(writing: Bool) -> String? {
    guard Bundle.main.object(forInfoDictionaryKey: "NSContactsUsageDescription") != nil else {
        return envelope(error: "not_allowed", message: "This app is missing NSContactsUsageDescription, so contacts methods will fail. Add this key to your bundle's Info.plist")
    }
    let status = CNContactStore.authorizationStatus(for: .contacts)
    if #available(iOS 18, *), status == .limited {
        return writing ? envelope(error: "permission_denied", message: "Contacts permission is required to do this operation") : nil
    }
    switch status {
    case .authorized:
        return nil
    case .denied, .restricted, .notDetermined:
        return envelope(error: "permission_denied", message: "Contacts permission is required to do this operation")
    default:
        return envelope(error: "permission_denied", message: "Contacts permission is required to do this operation")
    }
}

private func requestPermissions() async -> String {
    guard Bundle.main.object(forInfoDictionaryKey: "NSContactsUsageDescription") != nil else {
        return envelope(error: "not_allowed", message: "This app is missing NSContactsUsageDescription, so contacts methods will fail. Add this key to your bundle's Info.plist")
    }
    let store = CNContactStore()
    let granted = await withCheckedContinuation { continuation in
        store.requestAccess(for: .contacts) { ok, _ in continuation.resume(returning: ok) }
    }
    _ = granted
    return envelope(ok: permissionJson())
}

private func permissionJson() -> [String: Any] {
    let status = CNContactStore.authorizationStatus(for: .contacts)
    if #available(iOS 18, *), status == .limited {
        return [
            "can_ask_again": false,
            "expires": "never",
            "granted": true,
            "status": "granted",
            "access_privileges": "limited",
        ]
    }
    let name: String
    let privileges: String
    switch status {
    case .authorized:
        name = "granted"
        privileges = "all"
    case .denied, .restricted:
        name = "denied"
        privileges = "none"
    case .notDetermined:
        name = "undetermined"
        privileges = "none"
    default:
        name = "undetermined"
        privileges = "none"
    }
    let granted = name == "granted"
    return [
        "can_ask_again": status == .notDetermined,
        "expires": "never",
        "granted": granted,
        "status": name,
        "access_privileges": privileges,
    ]
}

private let allKeys: [CNKeyDescriptor] = [
    CNContactIdentifierKey as CNKeyDescriptor,
    CNContactGivenNameKey as CNKeyDescriptor,
    CNContactFamilyNameKey as CNKeyDescriptor,
    CNContactMiddleNameKey as CNKeyDescriptor,
    CNContactNamePrefixKey as CNKeyDescriptor,
    CNContactNameSuffixKey as CNKeyDescriptor,
    CNContactNicknameKey as CNKeyDescriptor,
    CNContactPhoneticGivenNameKey as CNKeyDescriptor,
    CNContactPhoneticFamilyNameKey as CNKeyDescriptor,
    CNContactPhoneticMiddleNameKey as CNKeyDescriptor,
    CNContactOrganizationNameKey as CNKeyDescriptor,
    CNContactPhoneticOrganizationNameKey as CNKeyDescriptor,
    CNContactJobTitleKey as CNKeyDescriptor,
    CNContactDepartmentNameKey as CNKeyDescriptor,
    CNContactPreviousFamilyNameKey as CNKeyDescriptor,
    CNContactNoteKey as CNKeyDescriptor,
    CNContactBirthdayKey as CNKeyDescriptor,
    CNContactNonGregorianBirthdayKey as CNKeyDescriptor,
    CNContactTypeKey as CNKeyDescriptor,
    CNContactPhoneNumbersKey as CNKeyDescriptor,
    CNContactEmailAddressesKey as CNKeyDescriptor,
    CNContactPostalAddressesKey as CNKeyDescriptor,
    CNContactUrlAddressesKey as CNKeyDescriptor,
    CNContactDatesKey as CNKeyDescriptor,
    CNContactInstantMessageAddressesKey as CNKeyDescriptor,
    CNContactRelationsKey as CNKeyDescriptor,
    CNContactSocialProfilesKey as CNKeyDescriptor,
    CNContactImageDataAvailableKey as CNKeyDescriptor,
    CNContactThumbnailImageDataKey as CNKeyDescriptor,
    CNContactImageDataKey as CNKeyDescriptor,
]

private func fetch(_ store: CNContactStore, keys: [CNKeyDescriptor], predicate: NSPredicate?) throws -> [CNContact] {
    var rows: [CNContact] = []
    let request = CNContactFetchRequest(keysToFetch: keys)
    request.predicate = predicate
    request.sortOrder = .userDefault
    try store.enumerateContacts(with: request) { contact, _ in rows.append(contact) }
    return rows
}

private func listContacts(_ store: CNContactStore, _ body: [String: Any], details: Bool) throws -> String {
    var rows = try fetch(store, keys: details ? allKeys : [CNContactIdentifierKey as CNKeyDescriptor, CNContactGivenNameKey as CNKeyDescriptor, CNContactFamilyNameKey as CNKeyDescriptor], predicate: nil)
    if let name = body["name"] as? String, !name.isEmpty {
        let needle = name.lowercased()
        rows = rows.filter {
            $0.givenName.lowercased().contains(needle) || $0.familyName.lowercased().contains(needle)
        }
    }
    rows = sortContacts(rows, body["sort_order"] as? String)
    let offset = body["offset"] as? Int ?? 0
    if offset > 0 { rows = Array(rows.dropFirst(min(offset, rows.count))) }
    if let limit = body["limit"] as? Int, limit > 0 { rows = Array(rows.prefix(limit)) }
    if !details { return envelope(ok: rows.map { ["id": $0.identifier] }) }
    let fields = body["fields"] as? [String]
    return envelope(ok: rows.map { contactJson($0, fields: fields) })
}

private func countContacts(_ store: CNContactStore, _ body: [String: Any]) throws -> String {
    let listed = try listContacts(store, body, details: false)
    guard let data = payload(listed), let ok = data["data"] as? [Any] else { return listed }
    return envelope(ok: ok.count)
}

private func oneContact(_ store: CNContactStore, _ id: String, fields: [String]?) throws -> String {
    let predicate = CNContact.predicateForContacts(withIdentifiers: [id])
    guard let contact = try fetch(store, keys: allKeys, predicate: predicate).first else {
        return envelope(error: "not_found", message: "Contact with id \(id) could not be found")
    }
    return envelope(ok: contactJson(contact, fields: fields))
}

private func sortContacts(_ rows: [CNContact], _ order: String?) -> [CNContact] {
    switch order {
    case "familyName":
        return rows.sorted { $0.familyName.localizedCaseInsensitiveCompare($1.familyName) == .orderedAscending }
    case "givenName":
        return rows.sorted { $0.givenName.localizedCaseInsensitiveCompare($1.givenName) == .orderedAscending }
    case "none":
        return rows
    default:
        return rows
    }
}

private func createContact(_ store: CNContactStore, _ body: [String: Any]) throws -> String {
    let contact = CNMutableContact()
    apply(contact, body, replace: true)
    let request = CNSaveRequest()
    request.add(contact, toContainerWithIdentifier: body["container_id"] as? String)
    try store.execute(request)
    return envelope(ok: ["id": contact.identifier])
}

private func deleteContact(_ store: CNContactStore, _ id: String) throws -> String {
    let predicate = CNContact.predicateForContacts(withIdentifiers: [id])
    guard let contact = try fetch(store, keys: [CNContactIdentifierKey as CNKeyDescriptor], predicate: predicate).first else {
        return envelope(error: "not_found", message: "Contact with id \(id) could not be found")
    }
    let mutable = contact.mutableCopy() as! CNMutableContact
    let request = CNSaveRequest()
    request.delete(mutable)
    try store.execute(request)
    return envelope(ok: NSNull())
}

private func patchContact(_ store: CNContactStore, _ body: [String: Any], replace: Bool) throws -> String {
    guard let id = requireId(body) else { return envelope(error: "invalid_payload", message: "Contact id is required") }
    let predicate = CNContact.predicateForContacts(withIdentifiers: [id])
    guard let contact = try fetch(store, keys: allKeys, predicate: predicate).first else {
        return envelope(error: "not_found", message: "Contact with id \(id) could not be found")
    }
    let mutable = contact.mutableCopy() as! CNMutableContact
    apply(mutable, body, replace: replace)
    let request = CNSaveRequest()
    request.update(mutable)
    try store.execute(request)
    return envelope(ok: NSNull())
}

private func apply(_ contact: CNMutableContact, _ body: [String: Any], replace: Bool) {
    func text(_ key: String, _ write: (String) -> Void, _ clear: () -> Void) {
        if let value = body[key] as? String { write(value) }
        else if replace || body[key] is NSNull { clear() }
    }
    text("given_name", { contact.givenName = $0 }, { contact.givenName = "" })
    text("family_name", { contact.familyName = $0 }, { contact.familyName = "" })
    text("middle_name", { contact.middleName = $0 }, { contact.middleName = "" })
    text("prefix", { contact.namePrefix = $0 }, { contact.namePrefix = "" })
    text("suffix", { contact.nameSuffix = $0 }, { contact.nameSuffix = "" })
    text("nickname", { contact.nickname = $0 }, { contact.nickname = "" })
    text("phonetic_given_name", { contact.phoneticGivenName = $0 }, { contact.phoneticGivenName = "" })
    text("phonetic_family_name", { contact.phoneticFamilyName = $0 }, { contact.phoneticFamilyName = "" })
    text("phonetic_middle_name", { contact.phoneticMiddleName = $0 }, { contact.phoneticMiddleName = "" })
    text("company", { contact.organizationName = $0 }, { contact.organizationName = "" })
    text("phonetic_company_name", { contact.phoneticOrganizationName = $0 }, { contact.phoneticOrganizationName = "" })
    text("job_title", { contact.jobTitle = $0 }, { contact.jobTitle = "" })
    text("department", { contact.departmentName = $0 }, { contact.departmentName = "" })
    text("maiden_name", { contact.previousFamilyName = $0 }, { contact.previousFamilyName = "" })
    text("note", { contact.note = $0 }, { contact.note = "" })
    if let date = body["birthday"] as? [String: Any] { contact.birthday = dateComponents(date) }
    else if replace { contact.birthday = nil }
    if let date = body["non_gregorian_birthday"] as? [String: Any] { contact.nonGregorianBirthday = dateComponents(date) }
    else if replace { contact.nonGregorianBirthday = nil }
    if body["phones"] != nil || replace {
        contact.phoneNumbers = (body["phones"] as? [[String: Any]] ?? []).compactMap { row in
            guard let number = row["number"] as? String else { return nil }
            return CNLabeledValue(label: row["label"] as? String, value: CNPhoneNumber(stringValue: number))
        }
    }
    if body["emails"] != nil || replace { contact.emailAddresses = labeled(body["emails"] as? [[String: Any]], value: "email") { $0 as NSString } }
    if body["url_addresses"] != nil || replace { contact.urlAddresses = labeled(body["url_addresses"] as? [[String: Any]], value: "url") { $0 as NSString } }
    if let type = body["contact_type"] as? String { contact.contactType = type == "company" ? .organization : .person }
}

private func labeled<T: NSCopying & NSSecureCoding>(_ rows: [[String: Any]]?, value key: String, cast: (String) -> T) -> [CNLabeledValue<T>] {
    (rows ?? []).compactMap { row in
        guard let value = row[key] as? String else { return nil }
        return CNLabeledValue(label: row["label"] as? String, value: cast(value))
    }
}

private func dateComponents(_ body: [String: Any]) -> DateComponents {
    var parts = DateComponents()
    if let day = body["day"] as? Int { parts.day = day }
    if let month = body["month"] as? Int { parts.month = month }
    if let year = body["year"] as? Int { parts.year = year }
    return parts
}

private func contactJson(_ contact: CNContact, fields: [String]?) -> [String: Any] {
    var row: [String: Any] = ["id": contact.identifier]
    func keep(_ name: String) -> Bool { fields == nil || fields?.isEmpty == true || fields?.contains(name) == true }
    if keep("given_name") { row["given_name"] = contact.givenName }
    if keep("family_name") { row["family_name"] = contact.familyName }
    if keep("middle_name") { row["middle_name"] = contact.middleName }
    if keep("full_name") { row["full_name"] = CNContactFormatter.string(from: contact, style: .fullName) ?? "" }
    if keep("prefix") { row["prefix"] = contact.namePrefix }
    if keep("suffix") { row["suffix"] = contact.nameSuffix }
    if keep("nickname") { row["nickname"] = contact.nickname }
    if keep("phonetic_given_name") { row["phonetic_given_name"] = contact.phoneticGivenName }
    if keep("phonetic_family_name") { row["phonetic_family_name"] = contact.phoneticFamilyName }
    if keep("phonetic_middle_name") { row["phonetic_middle_name"] = contact.phoneticMiddleName }
    if keep("company") { row["company"] = contact.organizationName }
    if keep("phonetic_company_name") { row["phonetic_company_name"] = contact.phoneticOrganizationName }
    if keep("job_title") { row["job_title"] = contact.jobTitle }
    if keep("department") { row["department"] = contact.departmentName }
    if keep("maiden_name") { row["maiden_name"] = contact.previousFamilyName }
    if keep("note") { row["note"] = contact.note }
    if keep("contact_type") { row["contact_type"] = contact.contactType == .organization ? "company" : "person" }
    if keep("phones") {
        row["phones"] = contact.phoneNumbers.map { ["id": $0.identifier, "label": $0.label ?? "", "number": $0.value.stringValue] }
    }
    if keep("emails") { row["emails"] = contact.emailAddresses.map { labeledJson($0, "email") { $0 as String } } }
    if keep("url_addresses") { row["url_addresses"] = contact.urlAddresses.map { labeledJson($0, "url") { $0 as String } } }
    if keep("birthday"), let birthday = contact.birthday { row["birthday"] = partsJson(birthday) }
    return row
}

private func labeledJson<T>(_ value: CNLabeledValue<T>, _ key: String, _ read: (T) -> String) -> [String: Any] {
    ["id": value.identifier, "label": value.label ?? "", key: read(value.value)]
}

private func partsJson(_ parts: DateComponents) -> [String: Any] {
    var row: [String: Any] = [:]
    if let day = parts.day { row["day"] = day }
    if let month = parts.month { row["month"] = month }
    if let year = parts.year { row["year"] = year }
    return row
}

private func field(_ store: CNContactStore, _ method: String, _ id: String, _ body: [String: Any]) throws -> String {
    let predicate = CNContact.predicateForContacts(withIdentifiers: [id])
    guard let contact = try fetch(store, keys: allKeys, predicate: predicate).first else {
        return envelope(error: "not_found", message: "Contact with id \(id) could not be found")
    }
    let json = contactJson(contact, fields: nil)
    if method.hasPrefix("get_") {
        let key = String(method.dropFirst(4))
        if key == "phones" || key == "emails" || key == "addresses" || key == "dates" || key == "im_addresses" || key == "relations" || key == "social_profiles" || key == "url_addresses" || key == "extra_names" {
            return envelope(ok: json[key] ?? [])
        }
        if key == "is_favourite" { return envelope(ok: false) }
        if key == "image" || key == "thumbnail" {
            let data = key == "image" ? contact.imageData : contact.thumbnailImageData
            guard let data else { return envelope(ok: NSNull()) }
            let url = FileManager.default.temporaryDirectory.appendingPathComponent("contact-\(id)-\(key).jpg")
            try data.write(to: url)
            return envelope(ok: ["uri": url.absoluteString])
        }
        if let value = json[key] { return envelope(ok: value) }
        return envelope(ok: NSNull())
    }
    if method.hasPrefix("set_") {
        let key = String(method.dropFirst(4))
        var patch = body
        patch[key] = body["value"] ?? NSNull()
        return try patchContact(store, patch.merging(["id": id]) { $1 }, replace: false)
    }
    if method.hasPrefix("add_") || method.hasPrefix("update_") || method.hasPrefix("delete_") {
        return try listEdit(store, method, id, body, contact)
    }
    return envelope(error: "method_not_found", message: "Unknown contacts method '\(method)'")
}

private func listEdit(_ store: CNContactStore, _ method: String, _ id: String, _ body: [String: Any], _ contact: CNContact) throws -> String {
    let mutable = contact.mutableCopy() as! CNMutableContact
    if method == "add_phone" {
        guard let phone = body["phone"] as? [String: Any], let number = phone["number"] as? String, !number.isEmpty else {
            return envelope(error: "invalid_payload", message: "Phone number is required")
        }
        let label = phone["label"] as? String
        let value = CNLabeledValue(label: label, value: CNPhoneNumber(stringValue: number))
        mutable.phoneNumbers.append(value)
        try save(store, mutable)
        return envelope(ok: value.identifier)
    }
    if method == "delete_phone" {
        guard let item = body["item_id"] as? String, !item.isEmpty else {
            return envelope(error: "invalid_payload", message: "Missing parameter: item_id")
        }
        mutable.phoneNumbers.removeAll { $0.identifier == item }
        try save(store, mutable)
        return envelope(ok: NSNull())
    }
    if method == "add_email" {
        guard let email = body["email"] as? [String: Any], let address = email["email"] as? String, !address.isEmpty else {
            return envelope(error: "invalid_payload", message: "Email is required")
        }
        let value = CNLabeledValue(label: email["label"] as? String, value: address as NSString)
        mutable.emailAddresses.append(value)
        try save(store, mutable)
        return envelope(ok: value.identifier)
    }
    if method == "delete_email" {
        guard let item = body["item_id"] as? String, !item.isEmpty else {
            return envelope(error: "invalid_payload", message: "Missing parameter: item_id")
        }
        mutable.emailAddresses.removeAll { $0.identifier == item }
        try save(store, mutable)
        return envelope(ok: NSNull())
    }
    return envelope(error: "unavailable", message: "\(method) is not available")
}

private func save(_ store: CNContactStore, _ contact: CNMutableContact) throws {
    let request = CNSaveRequest()
    request.update(contact)
    try store.execute(request)
}

private func containerField(_ store: CNContactStore, _ body: [String: Any], name: Bool) throws -> String {
    guard let id = requireId(body) else { return envelope(error: "invalid_payload", message: "Contact id is required") }
    guard let container = try store.containers(matching: CNContainer.predicateForContainerOfGroup(withIdentifier: id)).first
            ?? store.containers(matching: nil).first(where: { $0.identifier == id }) else {
        return envelope(error: "not_found", message: "Container with id \(id) could not be found")
    }
    if name { return envelope(ok: container.name) }
    let type: String
    switch container.type {
    case .local: type = "local"
    case .exchange: type = "exchange"
    case .cardDAV: type = "cardDAV"
    default: type = "unassigned"
    }
    return envelope(ok: type)
}

private func findGroup(_ store: CNContactStore, _ body: [String: Any]) throws -> CNGroup? {
    guard let id = requireId(body) else { return nil }
    return try store.groups(matching: CNGroup.predicateForGroups(withIdentifiers: [id])).first
}

private func missingIdOrGroup(_ body: [String: Any]) -> String {
    if requireId(body) == nil { return envelope(error: "invalid_payload", message: "Contact id is required") }
    return envelope(error: "not_found", message: "Group with id \(body["id"] as? String ?? "") could not be found")
}

private func membership(_ store: CNContactStore, _ body: [String: Any], add: Bool) throws -> String {
    guard let group = try findGroup(store, body) else { return missingIdOrGroup(body) }
    guard let contactId = body["contact_id"] as? String, !contactId.isEmpty else {
        return envelope(error: "invalid_payload", message: "Contact id is required")
    }
    let predicate = CNContact.predicateForContacts(withIdentifiers: [contactId])
    guard let contact = try fetch(store, keys: [CNContactIdentifierKey as CNKeyDescriptor], predicate: predicate).first else {
        return envelope(error: "not_found", message: "Contact with id \(contactId) could not be found")
    }
    let request = CNSaveRequest()
    let mutable = group.mutableCopy() as! CNMutableGroup
    if add { request.addMember(contact, to: mutable) }
    else { request.removeMember(contact, from: mutable) }
    try store.execute(request)
    return envelope(ok: NSNull())
}

private func requireId(_ body: [String: Any]) -> String? {
    guard let id = body["id"] as? String, !id.isEmpty else { return nil }
    return id
}

private func payload(_ raw: String) -> [String: Any]? {
    guard let data = raw.data(using: .utf8),
          let value = try? JSONSerialization.jsonObject(with: data) else { return nil }
    if value is NSNull { return [:] }
    return value as? [String: Any]
}

func envelope(ok value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode contacts"}"#
}

func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode contacts error"}"#
}
