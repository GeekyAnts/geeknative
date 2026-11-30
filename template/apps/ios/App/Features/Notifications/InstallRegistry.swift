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
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            DispatchQueue.main.async {
                switch settings.authorizationStatus {
                case .notDetermined:
                    SystemNotificationScheduler.shared.requestPermission { granted in
                        if granted { notifications.setEnabled(true) }
                        sync(enabled: granted)
                    }
                case .authorized, .provisional, .ephemeral:
                    sync(enabled: notifications.enabled)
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
            let collection = Firestore.firestore().collection(AppIdentity.installsCollection)
            collection.document(token).setData([
                "token": token,
                "platform": "ios",
                "enabled": enabled,
                "userId": "",
                "updatedAt": FieldValue.serverTimestamp(),
            ], merge: true) { error in
                if let error { NSLog("FCM install save failed: \(error.localizedDescription)") }
            }
        }
    }

    private static var ready: Bool {
        Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil
    }
}
