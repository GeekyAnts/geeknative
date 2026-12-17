import Foundation

/// Thin WebSocket shell. Rust (`sdk::ws`) decides when to connect, authenticate, resume, ping, and reconnect.
nonisolated final class LogicRealtime: @unchecked Sendable {
    static let shared = LogicRealtime()

    private let lock = NSLock()
    private var socket: URLSessionWebSocketTask?
    private var wait: Task<Void, Never>?

    static func start() {
        shared.handle(#"{"kind":"start"}"#)
    }

    private func handle(_ event: String) {
        apply(realtimeHandle(eventJson: event, nowMs: Self.now()))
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
        let task = URLSession.shared.webSocketTask(with: url)
        lock.lock()
        socket = task
        lock.unlock()
        task.resume()
        receive(task)
        handle(#"{"kind":"opened"}"#)
    }

    private func receive(_ task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(.string(let text)):
                self.handle(Self.textEvent(text))
                self.receive(task)
            default:
                self.handle(#"{"kind":"closed"}"#)
            }
        }
    }

    private func send(_ text: String) {
        lock.lock()
        let socket = self.socket
        lock.unlock()
        socket?.send(.string(text)) { _ in }
    }

    private func closeSocket() {
        lock.lock()
        let socket = self.socket
        self.socket = nil
        lock.unlock()
        socket?.cancel(with: .goingAway, reason: nil)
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
}
