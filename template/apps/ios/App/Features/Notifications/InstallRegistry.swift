import FirebaseAppCheck
import FirebaseCore
import FirebaseFirestore
import FirebaseMessaging
import Foundation
import UIKit
import UserNotifications

/// Writes this install when Firebase has issued a token.
/// Does nothing until GoogleService-Info.plist is in the app bundle.
enum InstallRegistry {
    /// Associates this install with a signed-in person. The next `sync` writes it.
    static func setUserId(_ userId: String) {
        UserDefaults.standard.set(userId, forKey: "installs.userId")
    }

    static func registerOnLaunch(notifications: any NotificationsRepository) async {
        guard ready else { return }
        let enabled = notifications.enabled
        let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        switch status {
        case .notDetermined:
            let granted = await SystemNotificationScheduler.shared.askPermission()
            notifications.setEnabled(granted)
            sync(enabled: granted)
        case .authorized, .provisional, .ephemeral:
            sync(enabled: enabled)
        default:
            break
        }
    }

    static func sync(enabled: Bool) {
        guard ready else { return }
        configureFirebase()
        UIApplication.shared.registerForRemoteNotifications()
        Messaging.messaging().token { token, error in
            guard let token else {
                if let error { NSLog("FCM token failed: \(error.localizedDescription)") }
                return
            }
            let defaults = UserDefaults.standard
            let registeredAt = defaults.string(forKey: "installs.registeredAt") ?? ISO8601DateFormatter().string(from: Date())
            defaults.set(registeredAt, forKey: "installs.registeredAt")
            let collection = Firestore.firestore().collection(AppIdentity.installsCollection)
            collection.document(token).setData([
                "token": token,
                "platform": "ios",
                "deviceLabel": Self.deviceLabel,
                "enabled": enabled,
                "userId": defaults.string(forKey: "installs.userId") ?? "",
                "registeredAt": registeredAt,
                "updatedAt": FieldValue.serverTimestamp(),
            ], merge: true) { error in
                if let error { NSLog("FCM install save failed: \(error.localizedDescription)") }
            }
        }
    }

    private static var deviceLabel: String {
        let name = UIDevice.current.name.trimmingCharacters(in: .whitespacesAndNewlines)
        if !name.isEmpty { return name }
        let model = UIDevice.current.model.trimmingCharacters(in: .whitespacesAndNewlines)
        return model.isEmpty ? "Unknown device" : model
    }

    private static var ready: Bool {
        Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil
    }

    /// App Check is installed once, before Firebase configures, so Firestore writes carry a token.
    private static func configureFirebase() {
        guard FirebaseApp.app() == nil else { return }
        #if DEBUG
        AppCheck.setAppCheckProviderFactory(AppCheckDebugProviderFactory())
        #else
        AppCheck.setAppCheckProviderFactory(DeviceCheckProviderFactory())
        #endif
        FirebaseApp.configure()
    }
}

/// Saves a push into the local inbox. The data keys match the payload `npm run notify` sends.
enum PushInbox {
    static func save(_ userInfo: [AnyHashable: Any], presentedBySystem: Bool = UIApplication.shared.applicationState != .active) {
        guard let id = userInfo["id"] as? String, !id.isEmpty,
              let title = userInfo["title"] as? String, !title.isEmpty
        else { return }
        let body = userInfo["body"] as? String ?? ""
        let kind = (userInfo["kind"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "push"
        let route = (userInfo["route"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        let createdAt = (userInfo["createdAt"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? ISO8601DateFormatter().string(from: Date())
        var routeParams: [String: String] = [:]
        if let raw = userInfo["routeParams"] as? String, !raw.isEmpty {
            guard let data = raw.data(using: .utf8),
                  let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            else { return }
            for (key, value) in parsed {
                guard let value = value as? String else { return }
                routeParams[key] = value
            }
        }
        save(
            AppNotification(
                id: id,
                kind: kind,
                title: title,
                body: body,
                createdAt: createdAt,
                readAt: nil,
                route: route,
                routeParams: routeParams,
                deliverAt: createdAt,
                deliveredAt: presentedBySystem ? NotificationsCoding.now() : nil
            ),
            presentedBySystem: presentedBySystem
        )
    }

    static func save(_ notification: AppNotification, presentedBySystem: Bool) {
        let repository = UserDefaultsNotificationsRepository(defaults: .standard)
        repository.scheduler = SystemNotificationScheduler.shared
        repository.presenter = NotificationPresentation.shared
        repository.shouldSuppress = NotificationPresentation.shared.shouldSuppress
        var row = notification
        if presentedBySystem { row.deliveredAt = row.deliveredAt ?? NotificationsCoding.now() }
        repository.upsert(row)
    }

    static func routeParams(from userInfo: [AnyHashable: Any]) -> [String: String] {
        guard let raw = userInfo["routeParams"] as? String, !raw.isEmpty,
              let data = raw.data(using: .utf8),
              let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return [:] }
        var routeParams: [String: String] = [:]
        for (key, value) in parsed {
            guard let value = value as? String else { return [:] }
            routeParams[key] = value
        }
        return routeParams
    }
}
