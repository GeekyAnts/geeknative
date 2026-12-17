import Foundation

/// One decoded realtime frame. `payload` is the JSON text of the frame Rust accepted.
struct RealtimeEvent: Equatable, Sendable {
    var kind: String
    var id: String?
    var payload: String
}

/// Thin WebSocket shell. Rust (`sdk::ws`) decides when to connect, authenticate, resume, ping, and reconnect.
nonisolated final class LogicRealtime: @unchecked Sendable {
    static let shared = LogicRealtime()

    /// Called after an inbound text frame. The repository drains [takeEvents] from here.
    nonisolated(unsafe) static var onEvents: (@Sendable () -> Void)?

    private let lock = NSLock()
    private var link: SocketLink?
    private var wait: Task<Void, Never>?

    static func start() {
        shared.handle(#"{"kind":"start"}"#)
    }

    static func stop() {
        shared.handle(#"{"kind":"stop"}"#)
    }

    static func background() {
        shared.handle(#"{"kind":"background"}"#)
    }

    static func foreground() {
        shared.handle(#"{"kind":"foreground"}"#)
    }

    /// Stores the bearer token Rust sends on the next open, and attaches to `sdk::http`. Pass nil to clear it.
    static func setAuthToken(_ token: String?) {
        setLogicAuthToken(token: token)
    }

    static func takeEvents() -> [RealtimeEvent] {
        parseEvents(realtimeTakeEvents())
    }

    private func handle(_ event: String, notify: Bool = false) {
        apply(realtimeHandle(eventJson: event, nowMs: Self.now()))
        if notify {
            let callback = Self.onEvents
            Task { @MainActor in
                callback?()
            }
        }
    }

    private func apply(_ encoded: String) {
        guard let data = encoded.data(using: .utf8),
              let actions = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
        else { return }
        for action in actions {
            switch action["op"] as? String {
            case "connect":
                if let url = action["url"] as? String { open(url) }
            case "send":
                if let text = action["text"] as? String { send(text) }
            case "close":
                closeSocket()
            case "wait":
                schedule((action["untilMs"] as? NSNumber)?.int64Value ?? 0)
            default:
                break
            }
        }
    }

    private func open(_ urlString: String) {
        guard let url = URL(string: urlString) else {
            handle(#"{"kind":"closed"}"#)
            return
        }
        lock.lock()
        let previous = link
        link = nil
        lock.unlock()
        previous?.abandon()
        let next = SocketLink(url: url, owner: self)
        lock.lock()
        link = next
        lock.unlock()
        next.start()
    }

    fileprivate func socketOpened(_ id: UUID) {
        guard isCurrent(id) else { return }
        handle(#"{"kind":"opened"}"#)
    }

    fileprivate func socketClosed(_ id: UUID) {
        lock.lock()
        guard link?.id == id else {
            lock.unlock()
            return
        }
        let current = link
        link = nil
        lock.unlock()
        current?.retire()
        handle(#"{"kind":"closed"}"#)
    }

    fileprivate func socketText(_ id: UUID, _ text: String) {
        guard isCurrent(id) else { return }
        handle(Self.textEvent(text), notify: true)
    }

    private func isCurrent(_ id: UUID) -> Bool {
        lock.lock()
        let current = link?.id == id
        lock.unlock()
        return current
    }

    private func send(_ text: String) {
        lock.lock()
        let task = link?.task
        lock.unlock()
        task?.send(.string(text)) { _ in }
    }

    private func closeSocket() {
        lock.lock()
        let current = link
        lock.unlock()
        current?.close()
    }

    private func schedule(_ untilMs: Int64) {
        lock.lock()
        wait?.cancel()
        wait = nil
        lock.unlock()
        guard untilMs > 0 else { return }
        let task = Task { [weak self] in
            let delay = Double(untilMs) / 1000 - Date().timeIntervalSince1970
            if delay > 0 {
                try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            }
            if Task.isCancelled { return }
            self?.handle(#"{"kind":"tick"}"#)
        }
        lock.lock()
        wait = task
        lock.unlock()
    }

    private static func now() -> Int64 {
        Int64(Date().timeIntervalSince1970 * 1000)
    }

    private static func textEvent(_ text: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: ["kind": "text", "text": text]),
              let encoded = String(data: data, encoding: .utf8)
        else { return #"{"kind":"text","text":""}"# }
        return encoded
    }

    private static func parseEvents(_ encoded: String) -> [RealtimeEvent] {
        guard let data = encoded.data(using: .utf8),
              let rows = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
        else { return [] }
        return rows.compactMap { row in
            guard let kind = row["kind"] as? String else { return nil }
            let id = row["id"] as? String
            let payloadObject = row["payload"] ?? [:]
            let payload: String
            if JSONSerialization.isValidJSONObject(payloadObject),
               let data = try? JSONSerialization.data(withJSONObject: payloadObject),
               let text = String(data: data, encoding: .utf8) {
                payload = text
            } else {
                payload = "{}"
            }
            return RealtimeEvent(kind: kind, id: id, payload: payload)
        }
    }
}

/// One live socket. A replaced socket drops its owner so its close does not reach Rust.
private final class SocketLink: NSObject, URLSessionWebSocketDelegate, @unchecked Sendable {
    let id = UUID()
    private(set) var task: URLSessionWebSocketTask!
    private var session: URLSession?
    private weak var owner: LogicRealtime?

    init(url: URL, owner: LogicRealtime) {
        self.owner = owner
        super.init()
        let session = URLSession(configuration: .default, delegate: self, delegateQueue: nil)
        self.session = session
        task = session.webSocketTask(with: url)
    }

    func retire() {
        owner = nil
        session?.finishTasksAndInvalidate()
        session = nil
    }

    func start() {
        task.resume()
        receive()
    }

    func close() {
        task.cancel(with: .goingAway, reason: nil)
    }

    /// Drops callbacks, then cancels. Used when a newer socket replaces this one.
    func abandon() {
        owner = nil
        task.cancel(with: .goingAway, reason: nil)
        retire()
    }

    func urlSession(
        _ session: URLSession,
        webSocketTask: URLSessionWebSocketTask,
        didOpenWithProtocol protocol: String?
    ) {
        owner?.socketOpened(id)
    }

    func urlSession(
        _ session: URLSession,
        webSocketTask: URLSessionWebSocketTask,
        didCloseWith closeCode: URLSessionWebSocketTask.CloseCode,
        reason: Data?
    ) {
        owner?.socketClosed(id)
    }

    private func receive() {
        task.receive { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(.string(let text)):
                self.owner?.socketText(self.id, text)
                self.receive()
            default:
                self.owner?.socketClosed(self.id)
            }
        }
    }
}
