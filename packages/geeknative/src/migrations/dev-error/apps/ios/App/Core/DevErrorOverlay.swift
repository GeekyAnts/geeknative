import Combine
import Foundation
import SwiftUI
import UIKit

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
    @State private var headerHeight: CGFloat = 0
    @State private var logHeight: CGFloat = 0
    @State private var minimized = false

    var body: some View {
        if let report = center.report {
            Group {
                if minimized {
                    Button { minimized = false } label: { minimizedBar(report) }
                        .buttonStyle(.plain)
                } else {
                    ZStack(alignment: .bottom) {
                        Color.black.opacity(0.001)
                            .ignoresSafeArea()
                            .contentShape(Rectangle())
                            .onTapGesture { minimized = true }
                        expandedCard(report)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .ignoresSafeArea()
                }
            }
            .onChange(of: center.report) { _, _ in minimized = false }
        }
    }

    private func minimizedBar(_ report: DevErrorReport) -> some View {
        Text(report.kind == "build" ? "Build error" : "Logic error")
            .font(AppTypography.title)
            .foregroundStyle(AppColors.onError)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(AppSpacing.md)
            .background(AppColors.error, in: RoundedRectangle(cornerRadius: AppRadius.lg))
            .padding(AppSpacing.lg)
    }

    private func expandedCard(_ report: DevErrorReport) -> some View {
        let maxCard = windowHeight * 0.5
        let logLimit = max(0, maxCard - headerHeight - AppSpacing.sm - AppSpacing.md * 2)
        return VStack(alignment: .leading, spacing: AppSpacing.sm) {
            HStack(alignment: .center, spacing: AppSpacing.md) {
                Text(report.kind == "build" ? "Build error" : "Logic error")
                    .font(AppTypography.title)
                    .foregroundStyle(AppColors.onError)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button(Strings.devErrorDismiss) { center.dismiss() }
                    .buttonStyle(DevErrorDismissButtonStyle())
            }
            .background {
                GeometryReader { proxy in
                    Color.clear.preference(key: DevErrorHeaderHeightKey.self, value: proxy.size.height)
                }
            }
            Group {
                if logHeight > logLimit, logLimit > 0 {
                    ScrollView { measuredLog(report) }
                        .frame(height: logLimit)
                } else {
                    measuredLog(report)
                }
            }
        }
        .padding(AppSpacing.md)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(AppColors.error, in: RoundedRectangle(cornerRadius: AppRadius.lg))
        .padding(AppSpacing.lg)
        .onPreferenceChange(DevErrorHeaderHeightKey.self) { headerHeight = $0 }
        .onPreferenceChange(DevErrorLogHeightKey.self) { logHeight = $0 }
    }

    private var windowHeight: CGFloat {
        UIApplication.shared.connectedScenes
            .compactMap { ($0 as? UIWindowScene)?.screen.bounds.height }
            .first ?? 0
    }

    private func measuredLog(_ report: DevErrorReport) -> some View {
        DevErrorLog(report: report)
            .background {
                GeometryReader { proxy in
                    Color.clear.preference(key: DevErrorLogHeightKey.self, value: proxy.size.height)
                }
            }
    }
}

/// Pill dismiss control: `error` label on an `onError` fill.
private struct DevErrorDismissButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(AppTypography.label)
            .foregroundStyle(AppColors.error)
            .padding(.horizontal, AppSpacing.lg)
            .padding(.vertical, AppSpacing.xs)
            .frame(minHeight: AppSize.touchTarget)
            .background(AppColors.onError, in: Capsule())
            .opacity(configuration.isPressed ? 0.8 : 1)
    }
}

private struct DevErrorLog: View {
    let report: DevErrorReport

    var body: some View {
        VStack(alignment: .leading, spacing: AppSpacing.sm) {
            Text(report.message)
                .font(AppTypography.body)
            if let location = report.location {
                Text(location)
                    .font(AppTypography.body)
                    .monospaced()
            }
            if let at = report.at {
                Text(Strings.devErrorInLocation(at: at))
                    .font(AppTypography.body)
                    .monospaced()
            }
            if let trace = report.trace {
                Text(trace)
                    .font(AppTypography.caption)
                    .monospaced()
            }
        }
        .foregroundStyle(AppColors.onError)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct DevErrorHeaderHeightKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = nextValue() }
}

private struct DevErrorLogHeightKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = nextValue() }
}

nonisolated enum DevErrorSupport {
    private nonisolated(unsafe) static let observer = DevErrorObserver()
    private nonisolated(unsafe) static var started = false

    static func start() {
        guard !started else { return }
        started = true
        setLogicErrorObserver(observer: observer)
        startDevErrorListener()
    }
}

private nonisolated final class DevErrorObserver: LogicErrorObserver, @unchecked Sendable {
    func onError(reportJson: String) {
        let json = reportJson
        DispatchQueue.main.async {
            DevErrorCenter.shared.show(json: json)
        }
    }
}

private nonisolated func startDevErrorListener() {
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

nonisolated enum DevErrorSupport {
    static func start() {}
}
#endif
