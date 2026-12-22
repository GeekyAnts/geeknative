import SwiftUI

/// Debug metrics panel. Release builds render nothing.
public struct DebugOverlay: View {
    public init() {}

    public var body: some View {
        #if DEBUG
        DebugOverlayLive()
        #else
        EmptyView()
        #endif
    }
}

#if DEBUG
private struct DebugOverlayLive: View {
    @State private var open = false
    @State private var query = ""
    @State private var sortByDuration = false
    @State private var expanded: String?
    @State private var snapshot: [String: Any] = ComponentTracker.shared.snapshotObject()

    var body: some View {
        VStack {
            Spacer()
            HStack {
                Spacer()
                if open {
                    panel
                } else {
                    Button("UI updates \(totalUpdates)") { open = true }
                        .buttonStyle(.borderedProminent)
                }
            }
        }
        .padding()
        .onReceive(Timer.publish(every: 0.5, on: .main, in: .common).autoconnect()) { _ in
            snapshot = ComponentTracker.shared.snapshotObject()
        }
    }

    private var totalUpdates: Int {
        intValue(snapshot["totalUpdates"])
    }

    private var paused: Bool {
        snapshot["paused"] as? Bool ?? false
    }

    private var components: [[String: Any]] {
        let rows = snapshot["components"] as? [[String: Any]] ?? []
        let filtered = rows.filter { row in
            query.isEmpty || ((row["component"] as? String) ?? "").localizedCaseInsensitiveContains(query)
        }
        return filtered.sorted { left, right in
            if sortByDuration {
                return doubleValue(left["maxDurationMs"]) > doubleValue(right["maxDurationMs"])
            }
            return intValue(left["updates"]) > intValue(right["updates"])
        }
    }

    private var slow: [[String: Any]] {
        Array(components.sorted { doubleValue($0["maxDurationMs"]) > doubleValue($1["maxDurationMs"]) }.prefix(3))
    }

    private var panel: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("UI updates").font(.headline)
                Spacer()
                Button("Close") { open = false }
            }
            Text("\(totalUpdates) executions · \(components.count) components\(paused ? " · paused" : "")")
                .font(.caption)
            TextField("Search", text: $query)
                .textFieldStyle(.roundedBorder)
            HStack {
                Button("Sort updates") { sortByDuration = false }
                Button("Sort duration") { sortByDuration = true }
            }
            HStack {
                Button(paused ? "Resume" : "Pause") {
                    if paused { ComponentTracker.shared.resume() } else { ComponentTracker.shared.pause() }
                    snapshot = ComponentTracker.shared.snapshotObject()
                }
                Button("Reset") {
                    ComponentTracker.shared.reset()
                    snapshot = ComponentTracker.shared.snapshotObject()
                }
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Slow components").font(.caption)
                    ForEach(slow, id: \.componentName) { row in
                        Text("\(row["component"] as? String ?? ""): \(String(format: "%.2f ms", doubleValue(row["maxDurationMs"])))")
                            .font(.caption2)
                    }
                    ForEach(components, id: \.componentName) { row in
                        let name = row["component"] as? String ?? ""
                        Button {
                            expanded = expanded == name ? nil : name
                        } label: {
                            HStack {
                                Text(name)
                                Spacer()
                                Text("\(intValue(row["updates"]))")
                                Text(String(format: "%.2f ms", doubleValue(row["lastDurationMs"])))
                            }
                        }
                        .buttonStyle(.plain)
                        if expanded == name {
                            ForEach(row["instances"] as? [[String: Any]] ?? [], id: \.instanceName) { instance in
                                HStack {
                                    Text(instance["instanceId"] as? String ?? "")
                                        .padding(.leading, 12)
                                    Spacer()
                                    Text("\(intValue(instance["updates"]))")
                                }
                                .font(.caption)
                            }
                        }
                    }
                    Text("Recent").font(.caption).padding(.top, 4)
                    ForEach(Array((snapshot["history"] as? [[String: Any]] ?? []).suffix(8).reversed().enumerated()), id: \.offset) { _, event in
                        Text("\(event["component"] as? String ?? "") · \(event["reason"] as? String ?? "")")
                            .font(.caption2)
                    }
                }
            }
        }
        .padding()
        .frame(maxWidth: 360, maxHeight: 420)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16))
    }
}

private extension Dictionary where Key == String, Value == Any {
    var componentName: String { self["component"] as? String ?? "" }
    var instanceName: String { self["instanceId"] as? String ?? "" }
}

private func intValue(_ value: Any?) -> Int {
    if let number = value as? Int { return number }
    if let number = value as? UInt64 { return Int(number) }
    if let number = value as? NSNumber { return number.intValue }
    return 0
}

private func doubleValue(_ value: Any?) -> Double {
    if let number = value as? Double { return number }
    if let number = value as? NSNumber { return number.doubleValue }
    return 0
}
#endif
