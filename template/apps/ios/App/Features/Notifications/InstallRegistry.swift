import FirebaseCore
import FirebaseFirestore
import FirebaseMessaging
import Foundation
import UIKit
import UserNotifications

/// Writes this install when Firebase has issued a token.
/// Does nothing until GoogleService-Info.plist is in the app bundle.
enum InstallRegistry {
    static func registerOnLaunch(notifications: any NotificationsRepository) {
        guard ready else { return }
        let enabled = notifications.enabled
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let status = settings.authorizationStatus
            DispatchQueue.main.async {
                switch status {
                case .notDetermined:
                    SystemNotificationScheduler.shared.requestPermission { granted in
                        sync(enabled: granted)
                    }
                case .authorized, .provisional, .ephemeral:
                    sync(enabled: enabled)
                default:
                    break
                }
            }
        }
    }

    static func sync(enabled: Bool) {
        guard ready else { return }
        if FirebaseApp.app() == nil { FirebaseApp.configure() }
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
                "userId": "",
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
}
