import Foundation

/// In-memory UI execution collector. Recording does not publish SwiftUI state.
public final class ComponentTracker: @unchecked Sendable {
    public static let shared = ComponentTracker()

    public struct UpdateEvent: Equatable, Sendable {
        public var component: String
        public var instanceId: String
        public var platform: String
        public var durationMs: Double
        public var reason: String
        public var timestamp: UInt64
    }

    private struct Bucket {
        var updates: UInt64 = 0
        var totalDurationMs: Double = 0
        var lastDurationMs: Double = 0
        var maxDurationMs: Double = 0
        var lastUpdated: UInt64 = 0
        var normal: UInt64 = 0
        var hotReload: UInt64 = 0
        var unknown: UInt64 = 0
    }

    private let lock = NSLock()
    private var paused = false
    #if DEBUG
    private var enabled = true
    #else
    private var enabled = false
    #endif
    private var components: [String: Bucket] = [:]
    private var instances: [String: [String: Bucket]] = [:]
    private var history: [UpdateEvent] = []
    private let historyLimit = 50
    private let reasons: Set<String> = ["initial", "state_update", "parent_update", "hot_reload", "unknown"]

    public var isEnabled: Bool {
        lock.lock()
        defer { lock.unlock() }
        return enabled
    }

    public func setEnabled(_ next: Bool) {
        lock.lock()
        enabled = next
        lock.unlock()
    }

    public func pause() {
        lock.lock()
        paused = true
        lock.unlock()
    }

    public func resume() {
        lock.lock()
        paused = false
        lock.unlock()
    }

    public func reset() {
        lock.lock()
        paused = false
        components = [:]
        instances = [:]
        history = []
        lock.unlock()
    }

    public func record(
        component: String,
        instanceId: String? = nil,
        durationMs: Double = 0,
        reason: String = "unknown",
        timestamp: UInt64? = nil,
        platform: String = "ios"
    ) {
        let name = component.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        let instance = (instanceId?.trimmingCharacters(in: .whitespacesAndNewlines)).flatMap { $0.isEmpty ? nil : $0 } ?? name
        let resolvedReason = reasons.contains(reason) ? reason : "unknown"
        let event = UpdateEvent(
            component: name,
            instanceId: instance,
            platform: platform,
            durationMs: durationMs.isFinite ? durationMs : 0,
            reason: resolvedReason,
            timestamp: timestamp ?? UInt64(Date().timeIntervalSince1970 * 1000)
        )
        lock.lock()
        defer { lock.unlock() }
        guard enabled, !paused else { return }
        add(&components[name, default: Bucket()], event)
        var byInstance = instances[name, default: [:]]
        add(&byInstance[instance, default: Bucket()], event)
        instances[name] = byInstance
        history.append(event)
        if history.count > historyLimit {
            history.removeFirst(history.count - historyLimit)
        }
    }

    public func snapshotObject() -> [String: Any] {
        lock.lock()
        defer { lock.unlock() }
        let rows: [[String: Any]] = components.keys.sorted().map { name in
            let bucket = components[name] ?? Bucket()
            let instanceRows: [[String: Any]] = (instances[name] ?? [:]).keys.sorted().map { instanceId in
                metricsRow(component: name, instanceId: instanceId, bucket: instances[name]?[instanceId] ?? Bucket())
            }
            var row = metricsRow(component: name, instanceId: nil, bucket: bucket)
            row["instances"] = instanceRows
            return row
        }
        let total = rows.reduce(UInt64(0)) { sum, row in
            sum + ((row["updates"] as? UInt64) ?? UInt64((row["updates"] as? NSNumber)?.uint64Value ?? 0))
        }
        return [
            "paused": paused,
            "totalUpdates": total,
            "components": rows,
            "history": history.map { event in
                [
                    "component": event.component,
                    "instanceId": event.instanceId,
                    "platform": event.platform,
                    "durationMs": event.durationMs,
                    "reason": event.reason,
                    "timestamp": event.timestamp,
                ] as [String: Any]
            },
        ]
    }

    private func add(_ bucket: inout Bucket, _ event: UpdateEvent) {
        bucket.updates += 1
        bucket.totalDurationMs += event.durationMs
        bucket.lastDurationMs = event.durationMs
        bucket.maxDurationMs = max(bucket.maxDurationMs, event.durationMs)
        bucket.lastUpdated = event.timestamp
        switch event.reason {
        case "hot_reload": bucket.hotReload += 1
        case "unknown": bucket.unknown += 1
        default: bucket.normal += 1
        }
    }

    private func metricsRow(component: String, instanceId: String?, bucket: Bucket) -> [String: Any] {
        var row: [String: Any] = [
            "component": component,
            "updates": bucket.updates,
            "lastDurationMs": bucket.lastDurationMs,
            "averageDurationMs": bucket.updates == 0 ? 0 : bucket.totalDurationMs / Double(bucket.updates),
            "maxDurationMs": bucket.maxDurationMs,
            "lastUpdated": bucket.lastUpdated,
            "normal": bucket.normal,
            "hotReload": bucket.hotReload,
            "unknown": bucket.unknown,
        ]
        if let instanceId {
            row["instanceId"] = instanceId
        }
        return row
    }
}
