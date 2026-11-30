import SwiftUI

#if DEBUG
import Combine
import Darwin
#if canImport(InjectionLite)
import InjectionLite
#endif

@MainActor
final class HotReloadObserver: ObservableObject {
    static let shared = HotReloadObserver()
    @Published private(set) var count = 0
    private var cancellable: AnyCancellable?
    #if canImport(InjectionLite)
    // Keeps InjectionLite linked in Debug builds so `-ObjC` starts it under `run ios --hot`.
    private let keepLinked: AnyClass = InjectionLite.self
    #endif

    private init() {
        if ProcessInfo.processInfo.environment["GEEKNATIVE_HOT_RELOAD"] == "1" {
            setbuf(stdout, nil)
            setbuf(stderr, nil)
        }
        cancellable = NotificationCenter.default
            .publisher(for: Notification.Name("INJECTION_BUNDLE_NOTIFICATION"))
            .receive(on: RunLoop.main)
            .sink { [weak self] _ in
                self?.count += 1
            }
    }
}

@propertyWrapper
struct ObserveInjection: DynamicProperty {
    @ObservedObject private var observer = HotReloadObserver.shared
    var wrappedValue: Int { observer.count }
}

extension View {
    func enableInjection() -> some View {
        AnyView(self)
    }
}
#else
@propertyWrapper
struct ObserveInjection: DynamicProperty {
    var wrappedValue: Int { 0 }
}

extension View {
    @inline(__always)
    func enableInjection() -> some View {
        self
    }
}
#endif
