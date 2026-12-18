import Foundation
import Photos

/// Host plugin for `geeknative_media_library`. One `invoke` entry, same JSON envelope as a native module.
/// Reads and writes the system photo library through Photos.
public enum MediaLibraryPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "get_permission":
            return envelope(ok: LibraryAccess.read())
        case "request_permission":
            return envelope(ok: await LibraryAccess.requestRead())
        case "request_write_permission":
            return envelope(ok: await LibraryAccess.requestWrite())
        case "get_assets":
            return await assets(payloadJson)
        case "get_asset_info":
            return await info(payloadJson)
        case "create_asset":
            return await create(payloadJson)
        case "delete_assets":
            return await delete(payloadJson)
        case "get_albums":
            return await albums()
        case "create_album":
            return await createAlbum(payloadJson)
        case "add_assets_to_album":
            return await changeAlbum(payloadJson, add: true)
        case "remove_assets_from_album":
            return await changeAlbum(payloadJson, add: false)
        default:
            return envelope(error: "method_not_found", message: "Unknown media_library method '\(method)'")
        }
    }

    private static func assets(_ payloadJson: String) async -> String {
        guard LibraryAccess.canRead() else {
            return envelope(error: "permission_denied", message: "photo library permission was denied")
        }
        guard let query = AssetQuery.parse(payloadJson) else {
            return envelope(error: "unavailable", message: "The asset query could not be read")
        }
        let options = PHFetchOptions()
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: query.sort == "creation_time_asc")]
        if let albumId = query.albumId,
           let collection = PHAssetCollection.fetchAssetCollections(withLocalIdentifiers: [albumId], options: nil).firstObject {
            return envelope(ok: page(PHAsset.fetchAssets(in: collection, options: options), query: query))
        }
        let media = query.phMediaType
        let fetch = media == nil
            ? PHAsset.fetchAssets(with: options)
            : PHAsset.fetchAssets(with: media!, options: options)
        return envelope(ok: page(fetch, query: query))
    }

    private static func page(_ fetch: PHFetchResult<PHAsset>, query: AssetQuery) -> [String: Any] {
        let start = query.offset
        let limit = query.first
        if start >= fetch.count {
            return ["assets": [] as [[String: Any]], "end_cursor": NSNull(), "has_next_page": false]
        }
        let end = min(start + limit, fetch.count)
        var assets: [[String: Any]] = []
        for index in start..<end {
            assets.append(assetJson(fetch.object(at: index)))
        }
        let hasNext = end < fetch.count
        return [
            "assets": assets,
            "end_cursor": hasNext ? "offset:\(end)" : NSNull(),
            "has_next_page": hasNext,
        ]
    }

    private static func info(_ payloadJson: String) async -> String {
        guard LibraryAccess.canRead() else {
            return envelope(error: "permission_denied", message: "photo library permission was denied")
        }
        guard let id = stringField(payloadJson, "id") else {
            return envelope(error: "unavailable", message: "The asset could not be read")
        }
        guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject else {
            return envelope(error: "unavailable", message: "The asset is not in the library")
        }
        return envelope(ok: assetJson(asset))
    }

    private static func create(_ payloadJson: String) async -> String {
        guard LibraryAccess.canWrite() else {
            return envelope(error: "permission_denied", message: "photo library write permission was denied")
        }
        guard let raw = stringField(payloadJson, "local_uri"), let url = URL(string: raw) ?? URL(string: "file://\(raw)") else {
            return envelope(error: "unavailable", message: "The asset could not be read")
        }
        let video = isVideo(url)
        var created: String?
        do {
            try await PHPhotoLibrary.shared().performChanges {
                let request: PHAssetChangeRequest? = video
                    ? PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: url)
                    : PHAssetChangeRequest.creationRequestForAssetFromImage(atFileURL: url)
                created = request?.placeholderForCreatedAsset?.localIdentifier
            }
        } catch {
            return envelope(error: "unavailable", message: error.localizedDescription)
        }
        guard let created, let asset = PHAsset.fetchAssets(withLocalIdentifiers: [created], options: nil).firstObject else {
            return envelope(error: "unavailable", message: "The asset could not be saved")
        }
        return envelope(ok: assetJson(asset))
    }

    private static func delete(_ payloadJson: String) async -> String {
        guard LibraryAccess.canWrite() else {
            return envelope(error: "permission_denied", message: "photo library write permission was denied")
        }
        let ids = stringList(payloadJson, "ids")
        let fetch = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
        let count = fetch.count
        if count == 0 { return envelope(ok: 0) }
        do {
            try await PHPhotoLibrary.shared().performChanges {
                PHAssetChangeRequest.deleteAssets(fetch)
            }
        } catch {
            return envelope(error: "unavailable", message: error.localizedDescription)
        }
        return envelope(ok: count)
    }

    private static func albums() async -> String {
        guard LibraryAccess.canRead() else {
            return envelope(error: "permission_denied", message: "photo library permission was denied")
        }
        let fetch = PHAssetCollection.fetchAssetCollections(with: .album, subtype: .any, options: nil)
        var albums: [[String: Any]] = []
        fetch.enumerateObjects { collection, _, _ in
            let count = collection.estimatedAssetCount
            albums.append([
                "id": collection.localIdentifier,
                "title": collection.localizedTitle ?? "",
                "asset_count": count == NSNotFound ? 0 : count,
            ])
        }
        return envelope(ok: albums)
    }

    private static func createAlbum(_ payloadJson: String) async -> String {
        guard LibraryAccess.canWrite() else {
            return envelope(error: "permission_denied", message: "photo library write permission was denied")
        }
        guard let title = stringField(payloadJson, "title"), !title.isEmpty else {
            return envelope(error: "unavailable", message: "The album title could not be read")
        }
        var created: String?
        do {
            try await PHPhotoLibrary.shared().performChanges {
                let request = PHAssetCollectionChangeRequest.creationRequestForAssetCollection(withTitle: title)
                created = request.placeholderForCreatedAssetCollection.localIdentifier
            }
        } catch {
            return envelope(error: "unavailable", message: error.localizedDescription)
        }
        guard let created else {
            return envelope(error: "unavailable", message: "The album could not be created")
        }
        return envelope(ok: ["id": created, "title": title, "asset_count": 0] as [String: Any])
    }

    private static func changeAlbum(_ payloadJson: String, add: Bool) async -> String {
        guard LibraryAccess.canWrite() else {
            return envelope(error: "permission_denied", message: "photo library write permission was denied")
        }
        guard let albumId = stringField(payloadJson, "album_id"),
              let album = PHAssetCollection.fetchAssetCollections(withLocalIdentifiers: [albumId], options: nil).firstObject else {
            return envelope(error: "unavailable", message: "The album is not in the library")
        }
        let ids = stringList(payloadJson, "asset_ids")
        let assets = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
        let count = assets.count
        if count == 0 { return envelope(ok: 0) }
        do {
            try await PHPhotoLibrary.shared().performChanges {
                guard let request = PHAssetCollectionChangeRequest(for: album) else { return }
                if add { request.addAssets(assets) } else { request.removeAssets(assets) }
            }
        } catch {
            return envelope(error: "unavailable", message: error.localizedDescription)
        }
        return envelope(ok: count)
    }
}

struct AssetQuery {
    var first: Int
    var offset: Int
    var mediaType: String
    var albumId: String?
    var sort: String

    var phMediaType: PHAssetMediaType? {
        switch mediaType {
        case "video": return .video
        case "audio": return .audio
        case "photo": return .image
        default: return nil
        }
    }

    static func parse(_ json: String) -> AssetQuery? {
        guard let data = json.data(using: .utf8),
              let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        let first = (body["first"] as? NSNumber)?.intValue ?? 20
        let after = body["after"] as? String ?? ""
        let offset = after.hasPrefix("offset:") ? Int(after.dropFirst("offset:".count)) ?? 0 : 0
        return AssetQuery(
            first: first > 0 ? first : 20,
            offset: offset,
            mediaType: body["media_type"] as? String ?? "photo",
            albumId: body["album_id"] as? String,
            sort: body["sort"] as? String ?? "creation_time_desc"
        )
    }
}

private enum LibraryAccess {
    static func read() -> String {
        switch PHPhotoLibrary.authorizationStatus(for: .readWrite) {
        case .authorized: return "granted"
        case .limited: return "limited"
        case .denied, .restricted: return "denied"
        default: return "undetermined"
        }
    }

    static func canRead() -> Bool {
        let state = read()
        return state == "granted" || state == "limited"
    }

    static func canWrite() -> Bool {
        let status = PHPhotoLibrary.authorizationStatus(for: .addOnly)
        return status == .authorized || status == .limited || canRead()
    }

    static func requestRead() async -> String {
        if read() != "undetermined" { return read() }
        _ = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        return read()
    }

    static func requestWrite() async -> String {
        let status = PHPhotoLibrary.authorizationStatus(for: .addOnly)
        if status != .notDetermined { return writeState(status) }
        let updated = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        return writeState(updated)
    }

    static func writeState(_ status: PHAuthorizationStatus) -> String {
        switch status {
        case .authorized, .limited: return "granted"
        case .denied, .restricted: return "denied"
        default: return "undetermined"
        }
    }
}

private func assetJson(_ asset: PHAsset) -> [String: Any] {
    let kind: String
    switch asset.mediaType {
    case .video: kind = "video"
    case .audio: kind = "audio"
    default: kind = "photo"
    }
    let filename = PHAssetResource.assetResources(for: asset).first?.originalFilename ?? asset.localIdentifier
    return [
        "id": asset.localIdentifier,
        "uri": "ph://\(asset.localIdentifier)",
        "filename": filename,
        "media_type": kind,
        "width": asset.pixelWidth,
        "height": asset.pixelHeight,
        "duration_ms": asset.mediaType == .video ? Int(asset.duration * 1000) : NSNull(),
        "creation_time_ms": Int((asset.creationDate?.timeIntervalSince1970 ?? 0) * 1000),
    ]
}

private func isVideo(_ url: URL) -> Bool {
    let ext = url.pathExtension.lowercased()
    return ["mp4", "mov", "m4v"].contains(ext)
}

private func stringField(_ json: String, _ key: String) -> String? {
    guard let data = json.data(using: .utf8),
          let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
    return body[key] as? String
}

private func stringList(_ json: String, _ key: String) -> [String] {
    guard let data = json.data(using: .utf8),
          let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return [] }
    return body[key] as? [String] ?? []
}

private func envelope(ok value: Any?) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value ?? NSNull()])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode media library"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode media library error"}"#
}
