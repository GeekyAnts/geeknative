import Foundation
import os

typealias LogicPluginHandler = @Sendable (String, String) async -> String

/// Wires the shared Rust business logic crate (`logic/`) to native iOS HTTP (`URLSession`),
/// async key-value storage (`UserDefaults`), and any registered platform SDK plugins.
nonisolated enum LogicSdk {
    private static let sharedPlugins = LogicPluginRegistry()

    static func registerPlugin(_ sdk: String, handler: @escaping LogicPluginHandler) {
        sharedPlugins.register(sdk: sdk, handler: handler)
    }

    static func unregisterPlugin(_ sdk: String) {
        sharedPlugins.unregister(sdk: sdk)
    }

    static func configureLive(
        config: LogicSdkConfig = AppConfig.logicSdkConfig,
        session: URLSession = .shared,
        defaults: UserDefaults = .standard
    ) {
        AppSdks.registerLivePlugins { sdk, handler in
            sharedPlugins.registerIfAbsent(sdk: sdk, handler: handler)
        }
        configureLogicSdk(
            config: config,
            http: URLSessionPlatformHttp(session: session),
            storage: UserDefaultsPlatformStorage(defaults: defaults)
        )
        configureLogicPlugins(plugin: sharedPlugins)
    }

    static func configurePreview(
        config: LogicSdkConfig = AppConfig.logicSdkConfig,
        http: (any PlatformHttp)? = nil,
        storage: any PlatformStorage = InMemoryPlatformStorage(),
        plugins: [String: LogicPluginHandler] = [:]
    ) {
        configureLogicSdk(config: config, http: http, storage: storage)
        configureLogicPlugins(plugin: plugins.isEmpty ? sharedPlugins : LogicPluginRegistry(initial: plugins))
    }
}

nonisolated final class LogicPluginRegistry: PlatformPlugin {
    private let handlers: OSAllocatedUnfairLock<[String: LogicPluginHandler]>

    init(initial: [String: LogicPluginHandler] = [:]) {
        self.handlers = OSAllocatedUnfairLock(initialState: initial)
    }

    func register(sdk: String, handler: @escaping LogicPluginHandler) {
        handlers.withLock { $0[sdk] = handler }
    }

    func registerIfAbsent(sdk: String, handler: @escaping LogicPluginHandler) {
        handlers.withLock {
            if $0[sdk] == nil {
                $0[sdk] = handler
            }
        }
    }

    func unregister(sdk: String) {
        _ = handlers.withLock { $0.removeValue(forKey: sdk) }
    }

    func invoke(sdk: String, method: String, payloadJson: String) async throws -> String {
        let envKey = "GEEKNATIVE_MOCK_PLUGIN_\(sdk.uppercased().replacingOccurrences(of: "-", with: "_"))"
        if let mockJson = ProcessInfo.processInfo.environment[envKey],
           let mockReply = Self.lookupMockReply(raw: mockJson, method: method)
        {
            return mockReply
        }
        let handler = handlers.withLock { $0[sdk] }
        guard let handler else {
            let escaped = sdk.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
            return "{\"ok\":false,\"code\":\"not_installed\",\"message\":\"SDK plugin '\(escaped)' is not registered\"}"
        }
        return await handler(method, payloadJson)
    }

    private static func lookupMockReply(raw: String, method: String) -> String? {
        guard let data = raw.data(using: .utf8),
              let dict = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        else { return nil }
        if dict["ok"] is Bool { return raw }
        guard let entry = dict[method] else { return nil }
        if let entryString = entry as? String { return entryString }
        guard let bytes = try? JSONSerialization.data(withJSONObject: entry) else { return nil }
        return String(data: bytes, encoding: .utf8)
    }
}

nonisolated final class URLSessionPlatformHttp: PlatformHttp {
    private let session: URLSession

    init(session: URLSession = .shared) {
        self.session = session
    }

    func send(request: LogicHttpRequest) async throws -> LogicHttpResponse {
        guard let url = URL(string: request.url) else {
            throw LogicTransportError.Failed(reason: "Invalid URL: \(request.url)")
        }
        var urlRequest = URLRequest(url: url)
        urlRequest.httpMethod = request.method
        for header in request.headers {
            urlRequest.addValue(header.value, forHTTPHeaderField: header.name)
        }
        if let body = request.body {
            urlRequest.httpBody = Data(body.utf8)
        }
        do {
            let (data, response) = try await session.data(for: urlRequest)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw LogicTransportError.Failed(reason: "Non-HTTP response for \(request.url)")
            }
            var headers: [LogicHttpHeader] = []
            for (rawName, rawValue) in httpResponse.allHeaderFields {
                headers.append(
                    LogicHttpHeader(
                        name: String(describing: rawName),
                        value: String(describing: rawValue)
                    )
                )
            }
            return LogicHttpResponse(
                status: Int32(httpResponse.statusCode),
                headers: headers,
                body: String(decoding: data, as: UTF8.self)
            )
        } catch let error as LogicTransportError {
            throw error
        } catch {
            throw LogicTransportError.Failed(reason: error.localizedDescription)
        }
    }
}

nonisolated final class UserDefaultsPlatformStorage: PlatformStorage, @unchecked Sendable {
    private let defaults: UserDefaults
    private let keyPrefix: String

    init(defaults: UserDefaults = .standard, keyPrefix: String = "logic.") {
        self.defaults = defaults
        self.keyPrefix = keyPrefix
    }

    func get(key: String) async throws -> String? {
        defaults.string(forKey: keyPrefix + key) ?? defaults.string(forKey: key)
    }

    func set(key: String, value: String) async throws {
        defaults.set(value, forKey: keyPrefix + key)
    }

    func remove(key: String) async throws {
        defaults.removeObject(forKey: keyPrefix + key)
        defaults.removeObject(forKey: key)
    }

    func clear() async throws {
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix(keyPrefix) {
            defaults.removeObject(forKey: key)
        }
    }
}

nonisolated final class InMemoryPlatformStorage: PlatformStorage {
    private let state: OSAllocatedUnfairLock<[String: String]>

    init(initial: [String: String] = [:]) {
        self.state = OSAllocatedUnfairLock(initialState: initial)
    }

    func get(key: String) async throws -> String? {
        state.withLock { $0[key] }
    }

    func set(key: String, value: String) async throws {
        state.withLock { $0[key] = value }
    }

    func remove(key: String) async throws {
        _ = state.withLock { $0.removeValue(forKey: key) }
    }

    func clear() async throws {
        state.withLock { $0.removeAll() }
    }
}
