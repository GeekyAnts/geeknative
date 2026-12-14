import XCTest
@testable import GeeknativeAudio

final class AudioPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(AudioPlugin.invoke(method: "paste", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("paste") == true)
    }

    func testNotificationPermissionIsUnavailable() async throws {
        let body = try await json(AudioPlugin.invoke(method: "request_notification_permissions", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "unavailable")
    }

    func testASourceWithoutAUriIsRejected() async throws {
        let asset = try await json(AudioPlugin.invoke(
            method: "create_audio_player",
            payloadJson: #"{"source":{"asset_id":4},"options":{}}"#
        ))
        XCTAssertEqual(asset["code"] as? String, "invalid_argument")
        let number = try await json(AudioPlugin.invoke(
            method: "create_audio_player",
            payloadJson: #"{"source":4,"options":{}}"#
        ))
        XCTAssertEqual(number["code"] as? String, "invalid_argument")
    }

    func testCreatePlayAndStatus() async throws {
        let created = try await json(AudioPlugin.invoke(method: "create_audio_player", payloadJson: #"{"options":{}}"#))
        XCTAssertEqual(created["ok"] as? Bool, true)
        let data = try XCTUnwrap(created["data"] as? [String: Any])
        let id = try XCTUnwrap(data["id"] as? String)
        let played = try await json(AudioPlugin.invoke(method: "player_play", payloadJson: #"{"id":"\#(id)"}"#))
        XCTAssertEqual(played["ok"] as? Bool, true)
        XCTAssertTrue(played["data"] is NSNull)
        let status = try await json(AudioPlugin.invoke(method: "player_get_status", payloadJson: #"{"id":"\#(id)"}"#))
        let snapshot = try XCTUnwrap(status["data"] as? [String: Any])
        XCTAssertEqual(snapshot["id"] as? String, id)
        XCTAssertEqual(snapshot["mute"] as? Bool, false)
        let volume = try await json(AudioPlugin.invoke(
            method: "player_set_volume",
            payloadJson: #"{"id":"\#(id)","volume":2}"#
        ))
        XCTAssertEqual(volume["code"] as? String, "invalid_argument")
        let rate = try await json(AudioPlugin.invoke(
            method: "player_set_playback_rate",
            payloadJson: #"{"id":"\#(id)","rate":3}"#
        ))
        XCTAssertEqual(rate["code"] as? String, "invalid_argument")
    }

    func testLockScreenWithoutDoNotMixIsNotAllowed() async throws {
        _ = await AudioPlugin.invoke(method: "set_audio_mode", payloadJson: #"{"interruption_mode":"mix_with_others"}"#)
        let created = try await json(AudioPlugin.invoke(method: "create_audio_player", payloadJson: #"{"options":{}}"#))
        let id = try XCTUnwrap((created["data"] as? [String: Any])?["id"] as? String)
        let body = try await json(AudioPlugin.invoke(
            method: "player_set_active_for_lock_screen",
            payloadJson: #"{"id":"\#(id)","active":true,"metadata":{"title":"Track"}}"#
        ))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "not_allowed")
    }

    func testRecordingBeforePrepareIsNotPrepared() async throws {
        let created = try await json(AudioPlugin.invoke(method: "create_audio_recorder", payloadJson: "{}"))
        let id = try XCTUnwrap((created["data"] as? [String: Any])?["id"] as? String)
        let body = try await json(AudioPlugin.invoke(method: "recorder_record", payloadJson: #"{"id":"\#(id)"}"#))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "not_prepared")
    }

    func testPlaylistNextWrapsOnlyWhenLoopIsAll() async throws {
        let created = try await json(AudioPlugin.invoke(
            method: "create_audio_playlist",
            payloadJson: #"{"sources":["https://example.com/1.mp3","https://example.com/2.mp3"],"loop":"none"}"#
        ))
        let id = try XCTUnwrap((created["data"] as? [String: Any])?["id"] as? String)
        _ = await AudioPlugin.invoke(method: "playlist_skip_to", payloadJson: #"{"id":"\#(id)","index":1}"#)
        _ = await AudioPlugin.invoke(method: "playlist_next", payloadJson: #"{"id":"\#(id)"}"#)
        let stayed = try await json(AudioPlugin.invoke(method: "playlist_get_status", payloadJson: #"{"id":"\#(id)"}"#))
        XCTAssertEqual((stayed["data"] as? [String: Any])?["current_index"] as? Int, 1)
        _ = await AudioPlugin.invoke(method: "playlist_set_loop", payloadJson: #"{"id":"\#(id)","loop":"all"}"#)
        _ = await AudioPlugin.invoke(method: "playlist_next", payloadJson: #"{"id":"\#(id)"}"#)
        let wrapped = try await json(AudioPlugin.invoke(method: "playlist_get_status", payloadJson: #"{"id":"\#(id)"}"#))
        XCTAssertEqual((wrapped["data"] as? [String: Any])?["current_index"] as? Int, 0)
        let events = try await json(AudioPlugin.invoke(method: "playlist_take_events", payloadJson: #"{"id":"\#(id)"}"#))
        let rows = try XCTUnwrap(events["data"] as? [[String: Any]])
        XCTAssertEqual(rows.last?["current_index"] as? Int, 0)
        XCTAssertEqual(rows.last?["previous_index"] as? Int, 1)
    }

    func testPreloadIsConsumedByCreate() async throws {
        let loaded = try await json(AudioPlugin.invoke(
            method: "preload",
            payloadJson: #"{"source":"https://example.com/ios-cached.mp3"}"#
        ))
        XCTAssertEqual(loaded["ok"] as? Bool, true)
        _ = await AudioPlugin.invoke(
            method: "create_audio_player",
            payloadJson: #"{"source":"https://example.com/ios-cached.mp3","options":{}}"#
        )
        let list = try await json(AudioPlugin.invoke(method: "get_preloaded_sources", payloadJson: "{}"))
        let uris = try XCTUnwrap(list["data"] as? [String])
        XCTAssertFalse(uris.contains("https://example.com/ios-cached.mp3"))
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
