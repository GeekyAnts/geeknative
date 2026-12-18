import Foundation
import SwiftUI

#if DEBUG
import Darwin

struct DevErrorReport: Equatable {
    var kind: String
    var message: String
    var location: String?
    var at: String?
    var trace: String?
}

@MainActor
final class DevErrorCenter: ObservableObject {
    static let shared = DevErrorCenter()
    @Published var report: DevErrorReport?

    func show(json: String) {
        report = parseDevError(json)
    }

    func dismiss() {
        report = nil
    }
}

/// Debug panel for a shared-logic failure or a rebuild failure pushed by `make run`.
struct DevErrorOverlay: View {
    @ObservedObject private var center = DevErrorCenter.shared

    var body: some View {
        if let report = center.report {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(report.kind == "build" ? "Build error" : "Logic error")
                        .font(.headline)
                    Spacer()
                    Button("Dismiss") { center.dismiss() }
                }
                Text(report.message)
                if let location = report.location {
                    Text(location).font(.footnote.monospaced())
                }
                if let at = report.at {
                    Text("in \(at)").font(.footnote.monospaced())
                }
                if let trace = report.trace {
                    Text(trace)
                        .font(.caption.monospaced())
                        .lineLimit(12)
                }
            }
            .padding()
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.red.opacity(0.92))
            .foregroundStyle(.white)
        }
    }
}

enum DevErrorSupport {
    private static let observer = DevErrorObserver()
    private static var started = false

    static func start() {
        guard !started else { return }
        started = true
        setLogicErrorObserver(observer: observer)
        startDevErrorListener()
    }
}

private final class DevErrorObserver: LogicErrorObserver, @unchecked Sendable {
    func onError(reportJson: String) {
        let json = reportJson
        DispatchQueue.main.async {
            DevErrorCenter.shared.show(json: json)
        }
    }
}

private func startDevErrorListener() {
    Thread.detachNewThread {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return }
        var reuse: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, socklen_t(MemoryLayout.size(ofValue: reuse)))
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = UInt16(47321).bigEndian
        addr.sin_addr.s_addr = inet_addr("127.0.0.1")
        let bound = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bound == 0, listen(fd, 4) == 0 else {
            close(fd)
            return
        }
        while true {
            let client = accept(fd, nil, nil)
            if client < 0 { continue }
            var data = Data()
            var buffer = [UInt8](repeating: 0, count: 8192)
            while true {
                let count = read(client, &buffer, buffer.count)
                if count <= 0 { break }
                data.append(buffer, count: count)
            }
            close(client)
            guard let json = String(data: data, encoding: .utf8) else { continue }
            DispatchQueue.main.async {
                DevErrorCenter.shared.show(json: json)
            }
        }
    }
}

private func parseDevError(_ json: String) -> DevErrorReport? {
    guard let data = json.data(using: .utf8),
          let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let message = object["message"] as? String
    else { return nil }
    let kind = object["kind"] as? String ?? "runtime"
    var location: String?
    if let loc = object["location"] as? [String: Any], let file = loc["file"] as? String {
        let line = (loc["line"] as? NSNumber)?.intValue ?? 0
        let column = (loc["column"] as? NSNumber)?.intValue ?? 1
        location = "\(file):\(line):\(column)"
    }
    return DevErrorReport(
        kind: kind,
        message: message,
        location: location,
        at: object["at"] as? String,
        trace: object["trace"] as? String
    )
}
#else
struct DevErrorOverlay: View {
    var body: some View { EmptyView() }
}

enum DevErrorSupport {
    static func start() {}
}
#endif
