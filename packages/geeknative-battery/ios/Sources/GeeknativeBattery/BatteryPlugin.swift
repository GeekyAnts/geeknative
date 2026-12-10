import Foundation
import UIKit

/// Host plugin for `geeknative_battery`. One `invoke` entry, same JSON envelope as a native module.
public enum BatteryPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "is_available":
            return envelope(ok: BatteryHost.available())
        case "get_battery_level":
            return envelope(ok: BatteryHost.level())
        case "get_battery_state":
            return envelope(ok: BatteryHost.state())
        case "is_low_power_mode_enabled":
            return envelope(ok: BatteryHost.lowPower())
        case "get_power_state":
            return envelope(ok: BatteryHost.powerState())
        case "is_battery_optimization_enabled":
            return envelope(ok: false)
        default:
            return envelope(error: "method_not_found", message: "Unknown battery method '\(method)'")
        }
    }
}

private enum BatteryHost {
    static func available() -> Bool {
        #if targetEnvironment(simulator)
        return false
        #else
        return true
        #endif
    }

    static func level() -> Double {
        UIDevice.current.isBatteryMonitoringEnabled = true
        let level = UIDevice.current.batteryLevel
        if level < 0 { return -1 }
        return Double(level)
    }

    static func state() -> String {
        UIDevice.current.isBatteryMonitoringEnabled = true
        switch UIDevice.current.batteryState {
        case .unplugged: return "unplugged"
        case .charging: return "charging"
        case .full: return "full"
        default: return "unknown"
        }
    }

    static func lowPower() -> Bool {
        ProcessInfo.processInfo.isLowPowerModeEnabled
    }

    static func powerState() -> [String: Any] {
        [
            "battery_level": level(),
            "battery_state": state(),
            "low_power_mode": lowPower(),
        ]
    }
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode battery"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode battery error"}"#
}
