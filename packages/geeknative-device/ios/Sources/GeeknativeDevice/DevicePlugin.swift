import Darwin
import Foundation
import UIKit

/// Host plugin for `geeknative_device`. One `invoke` entry, same JSON envelope as a native module.
public enum DevicePlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await MainActor.run {
            switch method {
            case "get_info":
                return envelope(ok: DeviceHost.info())
            case "get_device_type":
                return envelope(ok: DeviceHost.deviceType())
            case "get_uptime":
                return envelope(ok: ProcessInfo.processInfo.systemUptime * 1000)
            case "get_max_memory":
                return envelope(ok: NSNull())
            case "get_platform_features":
                return envelope(ok: [String]())
            case "has_platform_feature":
                guard featureName(payloadJson) != nil else {
                    return envelope(error: "invalid_argument", message: "feature must be a non-empty string")
                }
                return envelope(ok: false)
            case "is_rooted_experimental":
                return envelope(ok: DeviceHost.jailbroken())
            case "is_sideloading_enabled":
                return envelope(ok: false)
            default:
                return envelope(error: "method_not_found", message: "Unknown device method '\(method)'")
            }
        }
    }
}

@MainActor
private enum DeviceHost {
    static func info() -> [String: Any] {
        let identifier = machineIdentifier()
        let build = sysctlString("kern.osversion")
        return [
            "brand": "Apple",
            "design_name": NSNull(),
            "device_name": UIDevice.current.name,
            "device_type": deviceType(),
            "is_device": isDevice,
            "manufacturer": "Apple",
            "model_id": identifier,
            "model_name": modelName(identifier),
            "os_build_fingerprint": NSNull(),
            "os_build_id": build ?? NSNull(),
            "os_internal_build_id": build ?? NSNull(),
            "os_name": UIDevice.current.systemName,
            "os_version": UIDevice.current.systemVersion,
            "platform_api_level": NSNull(),
            "product_name": NSNull(),
            "supported_cpu_architectures": architectures(),
            "total_memory": NSNumber(value: ProcessInfo.processInfo.physicalMemory),
        ]
    }

    static func deviceType() -> String {
        switch UIDevice.current.userInterfaceIdiom {
        case .phone: return "phone"
        case .pad: return "tablet"
        case .tv: return "tv"
        case .mac: return "desktop"
        default: return "unknown"
        }
    }

    static var isDevice: Bool {
        #if targetEnvironment(simulator)
        return false
        #else
        return true
        #endif
    }

    /// File presence only. A device can hide these paths, and a stock device can theoretically have one.
    static func jailbroken() -> Bool {
        if !isDevice { return false }
        let paths = [
            "/Applications/Cydia.app",
            "/Library/MobileSubstrate/MobileSubstrate.dylib",
            "/bin/bash",
            "/usr/sbin/sshd",
            "/etc/apt",
            "/private/var/lib/apt",
        ]
        return paths.contains { FileManager.default.fileExists(atPath: $0) }
    }
}

private func machineIdentifier() -> String {
    var systemInfo = utsname()
    uname(&systemInfo)
    let mirror = Mirror(reflecting: systemInfo.machine)
    return mirror.children.reduce(into: "") { identifier, element in
        guard let value = element.value as? Int8, value != 0 else { return }
        identifier.append(String(UnicodeScalar(UInt8(bitPattern: value))))
    }
}

private func modelName(_ identifier: String) -> String {
    let names = [
        "iPhone8,1": "iPhone 6s",
        "iPhone8,2": "iPhone 6s Plus",
        "iPhone8,4": "iPhone SE",
        "iPhone9,1": "iPhone 7",
        "iPhone9,3": "iPhone 7",
        "iPhone9,2": "iPhone 7 Plus",
        "iPhone9,4": "iPhone 7 Plus",
        "iPhone10,1": "iPhone 8",
        "iPhone10,4": "iPhone 8",
        "iPhone10,2": "iPhone 8 Plus",
        "iPhone10,5": "iPhone 8 Plus",
        "iPhone10,3": "iPhone X",
        "iPhone10,6": "iPhone X",
        "iPhone11,2": "iPhone XS",
        "iPhone11,4": "iPhone XS Max",
        "iPhone11,6": "iPhone XS Max",
        "iPhone11,8": "iPhone XR",
        "iPhone12,1": "iPhone 11",
        "iPhone12,3": "iPhone 11 Pro",
        "iPhone12,5": "iPhone 11 Pro Max",
        "iPhone12,8": "iPhone SE (2nd generation)",
        "iPhone13,1": "iPhone 12 mini",
        "iPhone13,2": "iPhone 12",
        "iPhone13,3": "iPhone 12 Pro",
        "iPhone13,4": "iPhone 12 Pro Max",
        "iPhone14,4": "iPhone 13 mini",
        "iPhone14,5": "iPhone 13",
        "iPhone14,2": "iPhone 13 Pro",
        "iPhone14,3": "iPhone 13 Pro Max",
        "iPhone14,6": "iPhone SE (3rd generation)",
        "iPhone14,7": "iPhone 14",
        "iPhone14,8": "iPhone 14 Plus",
        "iPhone15,2": "iPhone 14 Pro",
        "iPhone15,3": "iPhone 14 Pro Max",
        "iPhone15,4": "iPhone 15",
        "iPhone15,5": "iPhone 15 Plus",
        "iPhone16,1": "iPhone 15 Pro",
        "iPhone16,2": "iPhone 15 Pro Max",
        "iPhone17,3": "iPhone 16",
        "iPhone17,4": "iPhone 16 Plus",
        "iPhone17,1": "iPhone 16 Pro",
        "iPhone17,2": "iPhone 16 Pro Max",
        "iPhone18,1": "iPhone 17 Pro",
        "iPhone18,2": "iPhone 17 Pro Max",
        "iPhone18,3": "iPhone 17",
        "iPhone18,4": "iPhone Air",
        "iPad13,18": "iPad (10th generation)",
        "iPad13,19": "iPad (10th generation)",
        "iPad14,8": "iPad Air (11-inch) (6th generation)",
        "iPad14,9": "iPad Air (11-inch) (6th generation)",
        "iPad14,10": "iPad Air (13-inch) (6th generation)",
        "iPad14,11": "iPad Air (13-inch) (6th generation)",
        "iPad14,1": "iPad mini (6th generation)",
        "iPad14,2": "iPad mini (6th generation)",
        "iPad16,3": "iPad Pro (11-inch) (7th generation)",
        "iPad16,4": "iPad Pro (11-inch) (7th generation)",
        "iPad16,5": "iPad Pro (13-inch) (7th generation)",
        "iPad16,6": "iPad Pro (13-inch) (7th generation)",
    ]
    if identifier == "i386" || identifier == "x86_64" || identifier == "arm64" { return "Simulator" }
    return names[identifier] ?? identifier
}

private func architectures() -> [String] {
    #if arch(arm64)
    return ["arm64"]
    #elseif arch(x86_64)
    return ["x86_64"]
    #else
    return []
    #endif
}

private func sysctlString(_ name: String) -> String? {
    var size = 0
    guard sysctlbyname(name, nil, &size, nil, 0) == 0, size > 1 else { return nil }
    var buffer = [CChar](repeating: 0, count: size)
    guard sysctlbyname(name, &buffer, &size, nil, 0) == 0 else { return nil }
    return String(cString: buffer)
}

private func featureName(_ payloadJson: String) -> String? {
    guard let data = payloadJson.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let value = object["feature"] as? String,
          !value.isEmpty
    else { return nil }
    return value
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode device"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode device error"}"#
}
