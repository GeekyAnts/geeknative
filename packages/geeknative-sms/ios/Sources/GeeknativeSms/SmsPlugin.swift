import Foundation
import MessageUI
import UIKit
import UniformTypeIdentifiers

/// Host plugin for `geeknative_sms`. One `invoke` entry, same JSON envelope as a native module.
public enum SmsPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "is_available":
            let available = await MainActor.run { SmsHost.shared.available() }
            return envelope(ok: available)
        case "send_sms":
            return await SmsHost.shared.send(payloadJson)
        default:
            return envelope(error: "method_not_found", message: "Unknown sms method '\(method)'")
        }
    }
}

struct SmsAttachmentRequest {
    let uri: String
    let mimeType: String
    let filename: String
}

struct SmsParseFailure: Error {
    let message: String
}

struct SmsRequest {
    let addresses: [String]
    let message: String
    let attachments: [SmsAttachmentRequest]

    static func parse(_ payloadJson: String) -> Result<SmsRequest, SmsParseFailure> {
        guard let data = payloadJson.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return .failure(SmsParseFailure(message: "send_sms payload is not JSON"))
        }
        guard let addresses = object["addresses"] as? [String] else {
            return .failure(SmsParseFailure(message: "send_sms needs addresses"))
        }
        if addresses.isEmpty || addresses.contains(where: \.isEmpty) {
            return .failure(SmsParseFailure(message: "send_sms needs at least one address"))
        }
        let message = object["message"] as? String ?? ""
        var attachments: [SmsAttachmentRequest] = []
        if let rows = object["attachments"] as? [[String: Any]] {
            for row in rows {
                guard let uri = row["uri"] as? String, !uri.isEmpty,
                      let mimeType = row["mime_type"] as? String, !mimeType.isEmpty,
                      let filename = row["filename"] as? String, !filename.isEmpty else {
                    return .failure(SmsParseFailure(message: "an attachment needs a uri, mime_type, and filename"))
                }
                attachments.append(SmsAttachmentRequest(uri: uri, mimeType: mimeType, filename: filename))
            }
        }
        return .success(SmsRequest(addresses: addresses, message: message, attachments: attachments))
    }
}

func smsResultEnvelope(_ result: MessageComposeResult) -> String {
    switch result {
    case .sent:
        return envelope(ok: ["result": "sent"])
    case .cancelled:
        return envelope(ok: ["result": "cancelled"])
    default:
        return envelope(error: "send_failed", message: "The message could not be sent")
    }
}

@MainActor
final class SmsHost: NSObject, @preconcurrency MFMessageComposeViewControllerDelegate {
    static let shared = SmsHost()
    private var waiter: CheckedContinuation<String, Never>?

    func available() -> Bool {
        MFMessageComposeViewController.canSendText()
    }

    func send(_ payloadJson: String) async -> String {
        switch SmsRequest.parse(payloadJson) {
        case .failure(let failure):
            return envelope(error: "invalid_payload", message: failure.message)
        case .success(let request):
            guard available() else {
                return envelope(error: "unavailable", message: "SMS is not available")
            }
            guard waiter == nil else {
                return envelope(error: "unavailable", message: "An SMS composer is already open")
            }
            let controller = MFMessageComposeViewController()
            controller.messageComposeDelegate = self
            controller.recipients = request.addresses
            controller.body = request.message
            for attachment in request.attachments {
                guard let type = UTType(mimeType: attachment.mimeType) else {
                    return envelope(error: "invalid_payload", message: "Unknown attachment type '\(attachment.mimeType)'")
                }
                guard let url = URL(string: attachment.uri), let data = try? Data(contentsOf: url) else {
                    return envelope(error: "invalid_payload", message: "Could not read attachment '\(attachment.uri)'")
                }
                if !controller.addAttachmentData(data, typeIdentifier: type.identifier, filename: attachment.filename) {
                    return envelope(error: "invalid_payload", message: "Could not attach '\(attachment.filename)'")
                }
            }
            guard let presenter = topViewController() else {
                return envelope(error: "unavailable", message: "SMS is not available")
            }
            presenter.present(controller, animated: true)
            return await withCheckedContinuation { continuation in
                waiter = continuation
            }
        }
    }

    func messageComposeViewController(
        _ controller: MFMessageComposeViewController,
        didFinishWith result: MessageComposeResult
    ) {
        let pending = waiter
        waiter = nil
        controller.dismiss(animated: true) {
            pending?.resume(returning: smsResultEnvelope(result))
        }
    }

    private func topViewController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
        var controller = scene?.windows.first { $0.isKeyWindow }?.rootViewController
        while let presented = controller?.presentedViewController {
            controller = presented
        }
        return controller
    }
}

func envelope(ok value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode sms"}"#
}

func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode sms error"}"#
}
