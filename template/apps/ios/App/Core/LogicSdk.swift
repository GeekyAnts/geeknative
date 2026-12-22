import Foundation
import os

/// Wires the shared Rust business logic crate (`logic/`) to native iOS HTTP (`URLSession`)
/// and async key-value storage (`UserDefaults`).
nonisolated enum LogicSdk {
    static func configureLive(
        config: LogicSdkConfig = AppConfig.logicSdkConfig,
        session: URLSession = .shared,
        defaults: UserDefaults = .standard
    ) {
        configureLogicSdk(
            config: config,
            http: URLSessionPlatformHttp(session: session),
            storage: UserDefaultsPlatformStorage(defaults: defaults)
        )
        DevErrorSupport.start()
    }

    static func configurePreview(
        config: LogicSdkConfig = AppConfig.logicSdkConfig,
        http: (any PlatformHttp)? = nil,
        storage: any PlatformStorage = InMemoryPlatformStorage()
    ) {
        configureLogicSdk(config: config, http: http, storage: storage)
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
