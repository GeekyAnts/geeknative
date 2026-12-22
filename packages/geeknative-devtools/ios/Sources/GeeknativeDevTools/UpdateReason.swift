import Foundation

/// Marks `hot_reload` from InjectionLite reloads or a `GEEKNATIVE_HOT_RELOAD=1` session.
enum UpdateReason {
    static let injectionNotification = Notification.Name("INJECTION_BUNDLE_NOTIFICATION")

    static func classify(
        explicit: String?,
        hotReloadEnabled: Bool = HotReloadMonitor.shared.hotReloadEnabled,
        injectionCount: Int = HotReloadMonitor.shared.injectionCount
    ) -> String {
        if let explicit, !explicit.isEmpty, explicit != "unknown" {
            return explicit
        }
        if hotReloadEnabled || injectionCount > 0 {
            return "hot_reload"
        }
        return "unknown"
    }
}

final class HotReloadMonitor: @unchecked Sendable {
    static let shared = HotReloadMonitor()

    private let lock = NSLock()
    private var started = false
    private var injections = 0
    private var observer: NSObjectProtocol?

    var hotReloadEnabled: Bool {
        ProcessInfo.processInfo.environment["GEEKNATIVE_HOT_RELOAD"] == "1"
    }

    var injectionCount: Int {
        start()
        lock.lock()
        defer { lock.unlock() }
        return injections
    }

    func start() {
        lock.lock()
        defer { lock.unlock() }
        guard !started else { return }
        started = true
        observer = NotificationCenter.default.addObserver(
            forName: UpdateReason.injectionNotification,
            object: nil,
            queue: nil
        ) { [weak self] _ in
            self?.noteInjection()
        }
    }

    func noteInjection() {
        lock.lock()
        injections += 1
        lock.unlock()
    }

    func resetForTests() {
        lock.lock()
        injections = 0
        lock.unlock()
    }
}
