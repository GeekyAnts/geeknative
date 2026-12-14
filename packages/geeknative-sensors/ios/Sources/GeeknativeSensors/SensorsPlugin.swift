import CoreMotion
import Foundation
import UIKit

/// Host plugin for `geeknative_sensors`. One `invoke` entry, same JSON envelope as a native module.
public enum SensorsPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        await SensorHost.shared.invoke(method: method, payloadJson: payloadJson)
    }
}

private let gravity = 9.80665
private let bufferLimit = 256

private let deviceSensors = [
    "magnetometer_uncalibrated",
    "light_sensor",
    "device_motion",
    "accelerometer",
    "gyroscope",
    "magnetometer",
    "barometer",
]
private let deviceOps: Set<String> = [
    "is_available",
    "get_permissions",
    "request_permissions",
    "set_update_interval",
    "add_listener",
    "remove_subscription",
    "remove_all_listeners",
    "has_listeners",
    "get_listener_count",
    "take_updates",
]
private let pedometerOps: Set<String> = [
    "is_available",
    "get_permissions",
    "request_permissions",
    "get_step_count",
    "watch_step_count",
    "remove_subscription",
    "take_updates",
]

private final class SensorHost: @unchecked Sendable {
    static let shared = SensorHost()

    private let accelerometer = CMMotionManager()
    private let gyroscope = CMMotionManager()
    private let magnetometer = CMMotionManager()
    private let uncalibrated = CMMotionManager()
    private let motion = CMMotionManager()
    private let altimeter = CMAltimeter()
    private let pedometer = CMPedometer()
    private let queue = OperationQueue()
    private let lock = NSLock()
    private var listeners: [String: Set<String>] = [:]
    private var samples: [String: [[String: Any]]] = [:]

    private init() {
        queue.name = "geeknative-sensors"
        accelerometer.accelerometerUpdateInterval = 0.1
        gyroscope.gyroUpdateInterval = 0.1
        magnetometer.magnetometerUpdateInterval = 0.1
        uncalibrated.magnetometerUpdateInterval = 0.1
        motion.deviceMotionUpdateInterval = 0.1
    }

    func invoke(method: String, payloadJson: String) async -> String {
        guard let parsed = split(method) else {
            return envelope(error: "method_not_found", message: "Unknown sensors method '\(method)'")
        }
        let payload = jsonObject(payloadJson)
        if parsed.sensor == "pedometer" {
            return await pedometer(parsed.op, payload)
        }
        return await device(parsed.sensor, parsed.op, payload)
    }

    private func device(_ sensor: String, _ op: String, _ payload: [String: Any]) async -> String {
        switch op {
        case "is_available":
            return envelope(ok: available(sensor))
        case "get_permissions":
            return envelope(ok: permission(sensor, asked: false))
        case "request_permissions":
            if sensor == "device_motion" {
                await promptForMotion()
            }
            return envelope(ok: permission(sensor, asked: sensor == "device_motion"))
        case "set_update_interval":
            return setInterval(sensor, payload)
        case "add_listener":
            return addListener(sensor)
        case "remove_subscription":
            return remove(sensor, payload["id"] as? String)
        case "remove_all_listeners":
            return removeAll(sensor)
        case "has_listeners":
            return envelope(ok: count(sensor) > 0)
        case "get_listener_count":
            return envelope(ok: count(sensor))
        case "take_updates":
            return envelope(ok: drain(sensor))
        default:
            return envelope(error: "method_not_found", message: "Unknown sensors method '\(sensor)_\(op)'")
        }
    }

    private func pedometer(_ op: String, _ payload: [String: Any]) async -> String {
        switch op {
        case "is_available":
            return envelope(ok: CMPedometer.isStepCountingAvailable())
        case "get_permissions":
            return envelope(ok: motionPermission(asked: false))
        case "request_permissions":
            await promptForMotion()
            return envelope(ok: motionPermission(asked: true))
        case "get_step_count":
            return await stepCount(payload)
        case "watch_step_count":
            return addListener("pedometer")
        case "remove_subscription":
            return remove("pedometer", payload["id"] as? String)
        case "take_updates":
            return envelope(ok: drain("pedometer"))
        default:
            return envelope(error: "method_not_found", message: "Unknown sensors method 'pedometer_\(op)'")
        }
    }

    private func available(_ sensor: String) -> Bool {
        switch sensor {
        case "accelerometer": return accelerometer.isAccelerometerAvailable
        case "gyroscope": return gyroscope.isGyroAvailable
        case "magnetometer": return magnetometer.isMagnetometerAvailable
        case "magnetometer_uncalibrated": return uncalibrated.isMagnetometerAvailable
        case "barometer": return CMAltimeter.isRelativeAltitudeAvailable()
        case "light_sensor": return false
        case "device_motion": return motion.isDeviceMotionAvailable
        case "pedometer": return CMPedometer.isStepCountingAvailable()
        default: return false
        }
    }

    private func setInterval(_ sensor: String, _ payload: [String: Any]) -> String {
        if sensor == "barometer" || sensor == "light_sensor" {
            return envelope(error: "unavailable", message: "\(label(sensor)) cannot set an update interval.")
        }
        guard available(sensor) else {
            return envelope(error: "unavailable", message: "\(label(sensor)) is not available.")
        }
        guard let intervalMs = (payload["interval_ms"] as? NSNumber)?.doubleValue, intervalMs.isFinite, intervalMs >= 0 else {
            return envelope(error: "invalid_interval", message: "interval_ms must be a non-negative number of milliseconds.")
        }
        let seconds = intervalMs / 1000
        switch sensor {
        case "accelerometer": accelerometer.accelerometerUpdateInterval = seconds
        case "gyroscope": gyroscope.gyroUpdateInterval = seconds
        case "magnetometer": magnetometer.magnetometerUpdateInterval = seconds
        case "magnetometer_uncalibrated": uncalibrated.magnetometerUpdateInterval = seconds
        case "device_motion": motion.deviceMotionUpdateInterval = seconds
        default:
            return envelope(error: "unavailable", message: "\(label(sensor)) cannot set an update interval.")
        }
        return envelope(ok: NSNull())
    }

    private func addListener(_ sensor: String) -> String {
        guard available(sensor) else {
            return envelope(error: "unavailable", message: "\(label(sensor)) is not available.")
        }
        if (sensor == "device_motion" || sensor == "pedometer") && motionDenied() {
            return envelope(error: "permission_denied", message: "Motion permission was denied.")
        }
        let id = UUID().uuidString
        lock.lock()
        var ids = listeners[sensor] ?? []
        let first = ids.isEmpty
        ids.insert(id)
        listeners[sensor] = ids
        lock.unlock()
        if first { start(sensor) }
        return envelope(ok: ["id": id])
    }

    private func remove(_ sensor: String, _ id: String?) -> String {
        guard let id, !id.isEmpty else {
            return envelope(error: "invalid_subscription", message: "Subscription id is required.")
        }
        lock.lock()
        var ids = listeners[sensor] ?? []
        ids.remove(id)
        listeners[sensor] = ids
        let stopHardware = ids.isEmpty
        lock.unlock()
        if stopHardware { stop(sensor) }
        return envelope(ok: NSNull())
    }

    private func removeAll(_ sensor: String) -> String {
        lock.lock()
        listeners[sensor] = []
        lock.unlock()
        stop(sensor)
        return envelope(ok: NSNull())
    }

    private func start(_ sensor: String) {
        switch sensor {
        case "accelerometer":
            accelerometer.startAccelerometerUpdates(to: queue) { [weak self] data, _ in
                guard let self, let data else { return }
                self.push("accelerometer", [
                    "x": data.acceleration.x,
                    "y": data.acceleration.y,
                    "z": data.acceleration.z,
                    "timestamp": data.timestamp,
                ])
            }
        case "gyroscope":
            gyroscope.startGyroUpdates(to: queue) { [weak self] data, _ in
                guard let self, let data else { return }
                self.push("gyroscope", [
                    "x": data.rotationRate.x,
                    "y": data.rotationRate.y,
                    "z": data.rotationRate.z,
                    "timestamp": data.timestamp,
                ])
            }
        case "magnetometer":
            magnetometer.startMagnetometerUpdates(to: queue) { [weak self] data, _ in
                guard let self, let data else { return }
                self.push("magnetometer", [
                    "x": data.magneticField.x,
                    "y": data.magneticField.y,
                    "z": data.magneticField.z,
                    "timestamp": data.timestamp,
                ])
            }
        case "magnetometer_uncalibrated":
            uncalibrated.startMagnetometerUpdates(to: queue) { [weak self] data, _ in
                guard let self, let data else { return }
                self.push("magnetometer_uncalibrated", [
                    "x": data.magneticField.x,
                    "y": data.magneticField.y,
                    "z": data.magneticField.z,
                    "timestamp": data.timestamp,
                ])
            }
        case "barometer":
            altimeter.startRelativeAltitudeUpdates(to: queue) { [weak self] data, _ in
                guard let self, let data else { return }
                self.push("barometer", [
                    "pressure": data.pressure.doubleValue * 10,
                    "relative_altitude": data.relativeAltitude.doubleValue,
                    "timestamp": data.timestamp,
                ])
            }
        case "device_motion":
            motion.startDeviceMotionUpdates(using: referenceFrame(), to: queue) { [weak self] data, _ in
                guard let self, let data else { return }
                let user = data.userAcceleration
                let gravityVector = data.gravity
                let attitude = data.attitude
                let rate = data.rotationRate
                self.push("device_motion", [
                    "acceleration": [
                        "x": user.x * gravity,
                        "y": user.y * gravity,
                        "z": user.z * gravity,
                        "timestamp": data.timestamp,
                    ],
                    "acceleration_including_gravity": [
                        "x": (user.x + gravityVector.x) * gravity,
                        "y": (user.y + gravityVector.y) * gravity,
                        "z": (user.z + gravityVector.z) * gravity,
                        "timestamp": data.timestamp,
                    ],
                    "rotation": [
                        "alpha": attitude.yaw,
                        "beta": attitude.pitch,
                        "gamma": attitude.roll,
                        "timestamp": data.timestamp,
                    ],
                    "rotation_rate": [
                        "alpha": degrees(rate.z),
                        "beta": degrees(rate.y),
                        "gamma": degrees(rate.x),
                        "timestamp": data.timestamp,
                    ],
                    "interval": self.motion.deviceMotionUpdateInterval * 1000,
                    "orientation": self.orientationDegrees(),
                ])
            }
        case "pedometer":
            pedometer.startUpdates(from: Date()) { [weak self] data, _ in
                guard let self, let data else { return }
                self.push("pedometer", ["steps": data.numberOfSteps.doubleValue])
            }
        default:
            break
        }
    }

    private func stop(_ sensor: String) {
        switch sensor {
        case "accelerometer": accelerometer.stopAccelerometerUpdates()
        case "gyroscope": gyroscope.stopGyroUpdates()
        case "magnetometer": magnetometer.stopMagnetometerUpdates()
        case "magnetometer_uncalibrated": uncalibrated.stopMagnetometerUpdates()
        case "barometer": altimeter.stopRelativeAltitudeUpdates()
        case "device_motion": motion.stopDeviceMotionUpdates()
        case "pedometer": pedometer.stopUpdates()
        default: break
        }
    }

    private func stepCount(_ payload: [String: Any]) async -> String {
        guard let start = (payload["start"] as? NSNumber)?.doubleValue,
              let end = (payload["end"] as? NSNumber)?.doubleValue,
              start.isFinite, end.isFinite else {
            return envelope(error: "invalid_range", message: "Pedometer start and end must be unix milliseconds.")
        }
        if start > end {
            return envelope(error: "invalid_range", message: "Pedometer start must precede end.")
        }
        guard CMPedometer.isStepCountingAvailable() else {
            return envelope(error: "unavailable", message: "Pedometer step history is not available.")
        }
        if motionDenied() {
            return envelope(error: "permission_denied", message: "Motion permission was denied.")
        }
        return await withCheckedContinuation { continuation in
            let from = Date(timeIntervalSince1970: start / 1000)
            let to = Date(timeIntervalSince1970: end / 1000)
            pedometer.queryPedometerData(from: from, to: to) { data, error in
                if error != nil {
                    continuation.resume(returning: envelope(
                        error: "query_failed",
                        message: "An error occurred while querying pedometer data."
                    ))
                    return
                }
                let steps = data?.numberOfSteps.doubleValue ?? 0
                continuation.resume(returning: envelope(ok: ["steps": steps]))
            }
        }
    }

    private func promptForMotion() async {
        let status = CMPedometer.authorizationStatus()
        if status != .notDetermined { return }
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            let end = Date()
            let start = end.addingTimeInterval(-60)
            pedometer.queryPedometerData(from: start, to: end) { _, _ in
                continuation.resume()
            }
        }
    }

    private func permission(_ sensor: String, asked: Bool) -> [String: Any] {
        if sensor == "device_motion" { return motionPermission(asked: asked) }
        return grantedPermission(canAskAgain: true)
    }

    private func motionPermission(asked: Bool) -> [String: Any] {
        switch CMPedometer.authorizationStatus() {
        case .authorized:
            return grantedPermission(canAskAgain: true)
        case .denied, .restricted:
            return deniedPermission(canAskAgain: false)
        default:
            return [
                "status": "undetermined",
                "expires": "never",
                "granted": false,
                "can_ask_again": !asked,
            ]
        }
    }

    private func motionDenied() -> Bool {
        let status = CMPedometer.authorizationStatus()
        return status == .denied || status == .restricted
    }

    private func count(_ sensor: String) -> Int {
        lock.lock()
        defer { lock.unlock() }
        return listeners[sensor]?.count ?? 0
    }

    private func drain(_ sensor: String) -> [[String: Any]] {
        lock.lock()
        defer { lock.unlock() }
        let taken = samples[sensor] ?? []
        samples[sensor] = []
        return taken
    }

    private func push(_ sensor: String, _ sample: [String: Any]) {
        lock.lock()
        defer { lock.unlock() }
        guard let ids = listeners[sensor], !ids.isEmpty else { return }
        var queue = samples[sensor] ?? []
        queue.append(sample)
        if queue.count > bufferLimit {
            queue.removeFirst(queue.count - bufferLimit)
        }
        samples[sensor] = queue
    }

    private func orientationDegrees() -> Int {
        let read = {
            switch UIDevice.current.orientation {
            case .portrait: return 0
            case .landscapeLeft: return -90
            case .landscapeRight: return 90
            case .portraitUpsideDown: return 180
            default: return 0
            }
        }
        if Thread.isMainThread { return read() }
        return DispatchQueue.main.sync(execute: read)
    }
}

private func split(_ method: String) -> (sensor: String, op: String)? {
    if method.hasPrefix("pedometer_") {
        let op = String(method.dropFirst("pedometer_".count))
        return pedometerOps.contains(op) ? ("pedometer", op) : nil
    }
    for sensor in deviceSensors {
        let prefix = sensor + "_"
        if method.hasPrefix(prefix) {
            let op = String(method.dropFirst(prefix.count))
            return deviceOps.contains(op) ? (sensor, op) : nil
        }
    }
    return nil
}

private func referenceFrame() -> CMAttitudeReferenceFrame {
    let frames = CMMotionManager.availableAttitudeReferenceFrames()
    if frames.contains(.xMagneticNorthZVertical) { return .xMagneticNorthZVertical }
    return .xArbitraryCorrectedZVertical
}

private func degrees(_ radians: Double) -> Double {
    radians * 180 / .pi
}

private func label(_ sensor: String) -> String {
    sensor.replacingOccurrences(of: "_", with: " ")
}

private func grantedPermission(canAskAgain: Bool) -> [String: Any] {
    ["status": "granted", "expires": "never", "granted": true, "can_ask_again": canAskAgain]
}

private func deniedPermission(canAskAgain: Bool) -> [String: Any] {
    ["status": "denied", "expires": "never", "granted": false, "can_ask_again": canAskAgain]
}

private func jsonObject(_ json: String) -> [String: Any] {
    guard let data = json.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        return [:]
    }
    return object
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode sensors"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode sensors error"}"#
}
