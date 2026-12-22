import Foundation
import SwiftUI

/// Native UI execution tracking. Call sites stay in the app. Recording stays on the host collector.
public enum DevTools {
    /// Records one execution. Prefer ``measure(_:instanceId:reason:content:)`` when the body can be wrapped.
    public static func track(
        _ component: String,
        instanceId: String? = nil,
        durationMs: Double = 0,
        reason: String = "unknown"
    ) {
        ComponentTracker.shared.record(
            component: component,
            instanceId: instanceId,
            durationMs: durationMs,
            reason: UpdateReason.classify(explicit: reason)
        )
    }

    /// Times `content` and records that duration as one UI execution.
    public static func measure<Value>(
        _ component: String,
        instanceId: String? = nil,
        reason: String = "unknown",
        content: () -> Value
    ) -> Value {
        let start = CFAbsoluteTimeGetCurrent()
        let value = content()
        let durationMs = (CFAbsoluteTimeGetCurrent() - start) * 1000
        track(component, instanceId: instanceId, durationMs: durationMs, reason: reason)
        return value
    }

    /// Times a SwiftUI body and records that duration as one UI execution.
    public static func measure<Content: View>(
        _ component: String,
        instanceId: String? = nil,
        reason: String = "unknown",
        @ViewBuilder content: () -> Content
    ) -> Content {
        let start = CFAbsoluteTimeGetCurrent()
        let value = content()
        let durationMs = (CFAbsoluteTimeGetCurrent() - start) * 1000
        track(component, instanceId: instanceId, durationMs: durationMs, reason: reason)
        return value
    }
}
