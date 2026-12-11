import ImageIO
import UIKit
import UniformTypeIdentifiers

/// Host plugin for `geeknative_image_manipulator`. One `invoke` entry, same JSON envelope as a native module.
/// Transforms use `UIGraphicsImageRenderer`. The result is a file in the app cache directory.
public enum ImageManipulatorPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        guard method == "manipulate" else {
            return envelope(error: "method_not_found", message: "Unknown image_manipulator method '\(method)'")
        }
        guard let data = payloadJson.data(using: .utf8),
              let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let uri = body["uri"] as? String else {
            return envelope(error: "invalid_source", message: "The image could not be read")
        }
        do {
            let image = try ImageTransforms.load(uri)
            let actions = body["actions"] as? [[String: Any]] ?? []
            let transformed = try ImageTransforms.apply(image, actions: actions)
            let save = body["save"] as? [String: Any] ?? [:]
            return envelope(ok: try ImageTransforms.save(transformed, options: save))
        } catch let error as ManipulateError {
            return envelope(error: error.code, message: error.message)
        } catch {
            return envelope(error: "invalid_source", message: error.localizedDescription)
        }
    }
}

struct ManipulateError: Error {
    let code: String
    let message: String
}

enum ImageTransforms {
    static func load(_ uri: String) throws -> UIImage {
        let data: Data
        if uri.hasPrefix("data:image/") {
            guard let encoded = uri.split(separator: ",").last, let decoded = Data(base64Encoded: String(encoded)) else {
                throw ManipulateError(code: "invalid_source", message: "The image could not be read")
            }
            data = decoded
        } else {
            let path = uri.hasPrefix("file:") ? (URL(string: uri)?.path ?? uri) : uri
            guard let file = try? Data(contentsOf: URL(fileURLWithPath: path)) else {
                throw ManipulateError(code: "invalid_source", message: "The image could not be read")
            }
            data = file
        }
        guard let image = UIImage(data: data) else {
            throw ManipulateError(code: "invalid_source", message: "The image could not be read")
        }
        return image
    }

    static func apply(_ image: UIImage, actions: [[String: Any]]) throws -> UIImage {
        var current = normalized(image)
        for action in actions {
            guard let op = action["op"] as? String else {
                throw ManipulateError(code: "invalid_action", message: "An action must be an object")
            }
            switch op {
            case "resize":
                current = try resize(current, action: action)
            case "rotate":
                current = try rotate(current, degrees: (action["degrees"] as? NSNumber)?.doubleValue ?? 0)
            case "flip":
                current = try flip(current, axis: action["axis"] as? String ?? "")
            case "crop":
                current = try crop(current, action: action)
            default:
                throw ManipulateError(code: "invalid_action", message: "Unknown action '\(op)'")
            }
        }
        return current
    }

    static func resize(_ image: UIImage, action: [String: Any]) throws -> UIImage {
        let width = (action["width"] as? NSNumber)?.intValue
        let height = (action["height"] as? NSNumber)?.intValue
        guard width != nil || height != nil else {
            throw ManipulateError(code: "invalid_action", message: "A resize needs a width or a height")
        }
        let source = pixelSize(image)
        let nextWidth = width ?? Int((Double(source.width) * Double(height!) / Double(source.height)).rounded())
        let nextHeight = height ?? Int((Double(source.height) * Double(width!) / Double(source.width)).rounded())
        guard nextWidth > 0, nextHeight > 0 else {
            throw ManipulateError(code: "invalid_action", message: "A resize needs a positive size")
        }
        return draw(CGSize(width: nextWidth, height: nextHeight)) { _ in
            image.draw(in: CGRect(x: 0, y: 0, width: nextWidth, height: nextHeight))
        }
    }

    static func rotate(_ image: UIImage, degrees: Double) throws -> UIImage {
        guard degrees.isFinite else {
            throw ManipulateError(code: "invalid_action", message: "A rotation needs a number of degrees")
        }
        let turns = ((degrees.truncatingRemainder(dividingBy: 360)) + 360).truncatingRemainder(dividingBy: 360)
        if turns == 0 { return normalized(image) }
        if turns == 90 || turns == 180 || turns == 270 { return rotateSteps(image, degrees: Int(turns)) }
        let source = pixelSize(image)
        let radians = turns * .pi / 180
        let width = max(1, Int((source.width * abs(cos(radians)) + source.height * abs(sin(radians))).rounded()))
        let height = max(1, Int((source.width * abs(sin(radians)) + source.height * abs(cos(radians))).rounded()))
        let size = CGSize(width: width, height: height)
        return draw(size) { context in
            let cg = context.cgContext
            cg.translateBy(x: size.width / 2, y: size.height / 2)
            cg.rotate(by: CGFloat(radians))
            image.draw(in: CGRect(x: -source.width / 2, y: -source.height / 2, width: source.width, height: source.height))
        }
    }

    private static func rotateSteps(_ image: UIImage, degrees: Int) -> UIImage {
        let upright = normalized(image)
        guard let cgImage = upright.cgImage else { return upright }
        let sourceWidth = cgImage.width
        let sourceHeight = cgImage.height
        let width = degrees == 180 ? sourceWidth : sourceHeight
        let height = degrees == 180 ? sourceHeight : sourceWidth
        let source = bytes(of: cgImage)
        var output = [UInt8](repeating: 0, count: width * height * 4)
        for y in 0..<sourceHeight {
            for x in 0..<sourceWidth {
                let nextX: Int
                let nextY: Int
                switch degrees {
                case 90:
                    nextX = sourceHeight - 1 - y
                    nextY = x
                case 180:
                    nextX = sourceWidth - 1 - x
                    nextY = sourceHeight - 1 - y
                default:
                    nextX = y
                    nextY = sourceWidth - 1 - x
                }
                let from = (y * sourceWidth + x) * 4
                let to = (nextY * width + nextX) * 4
                output.replaceSubrange(to..<(to + 4), with: source[from..<(from + 4)])
            }
        }
        return makeImage(from: output, width: width, height: height) ?? upright
    }

    static func flip(_ image: UIImage, axis: String) throws -> UIImage {
        guard axis == "horizontal" || axis == "vertical" else {
            throw ManipulateError(code: "invalid_action", message: "A flip axis is horizontal or vertical")
        }
        let upright = normalized(image)
        guard let cgImage = upright.cgImage else { return upright }
        let width = cgImage.width
        let height = cgImage.height
        let source = bytes(of: cgImage)
        var output = [UInt8](repeating: 0, count: source.count)
        for y in 0..<height {
            for x in 0..<width {
                let nextX = axis == "horizontal" ? width - 1 - x : x
                let nextY = axis == "vertical" ? height - 1 - y : y
                let from = (y * width + x) * 4
                let to = (nextY * width + nextX) * 4
                output.replaceSubrange(to..<(to + 4), with: source[from..<(from + 4)])
            }
        }
        return makeImage(from: output, width: width, height: height) ?? upright
    }

    static func crop(_ image: UIImage, action: [String: Any]) throws -> UIImage {
        let originX = (action["origin_x"] as? NSNumber)?.intValue ?? -1
        let originY = (action["origin_y"] as? NSNumber)?.intValue ?? -1
        let width = (action["width"] as? NSNumber)?.intValue ?? 0
        let height = (action["height"] as? NSNumber)?.intValue ?? 0
        let source = pixelSize(image)
        if originX < 0 || originY < 0 || width < 1 || height < 1 || originX + width > Int(source.width) || originY + height > Int(source.height) {
            throw ManipulateError(code: "invalid_crop", message: "The crop leaves the image")
        }
        return draw(CGSize(width: width, height: height)) { _ in
            image.draw(in: CGRect(x: -originX, y: -originY, width: Int(source.width), height: Int(source.height)))
        }
    }

    static func save(_ image: UIImage, options: [String: Any]) throws -> [String: Any] {
        let format = options["format"] as? String ?? "jpeg"
        let compress = (options["compress"] as? NSNumber)?.doubleValue ?? 1
        let quality = compress.isFinite ? min(1, max(0, compress)) : 1
        let data: Data
        let mime: String
        let ext: String
        switch format {
        case "png":
            guard let encoded = image.pngData() else {
                throw ManipulateError(code: "invalid_action", message: "The image could not be saved")
            }
            data = encoded
            mime = "image/png"
            ext = "png"
        case "webp":
            data = try webpData(image, quality: quality)
            mime = "image/webp"
            ext = "webp"
        case "jpeg":
            guard let encoded = image.jpegData(compressionQuality: quality) else {
                throw ManipulateError(code: "invalid_action", message: "The image could not be saved")
            }
            data = encoded
            mime = "image/jpeg"
            ext = "jpg"
        default:
            throw ManipulateError(code: "invalid_action", message: "The save format is jpeg, png, or webp")
        }
        let url = cacheDirectory().appendingPathComponent("image-\(UUID().uuidString).\(ext)")
        try data.write(to: url)
        let size = pixelSize(image)
        return [
            "uri": url.absoluteString,
            "width": Int(size.width),
            "height": Int(size.height),
            "mime_type": mime,
            "base64": data.base64EncodedString(),
        ]
    }

    private static func webpData(_ image: UIImage, quality: Double) throws -> Data {
        guard let cgImage = image.cgImage else {
            throw ManipulateError(code: "invalid_action", message: "The image could not be saved")
        }
        let data = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(data, UTType.webP.identifier as CFString, 1, nil) else {
            throw ManipulateError(code: "invalid_action", message: "The image could not be saved")
        }
        CGImageDestinationAddImage(destination, cgImage, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else {
            throw ManipulateError(code: "invalid_action", message: "The image could not be saved")
        }
        return data as Data
    }

    private static func normalized(_ image: UIImage) -> UIImage {
        let size = pixelSize(image)
        return draw(size) { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
    }

    private static func pixelSize(_ image: UIImage) -> CGSize {
        CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
    }

    private static func draw(_ size: CGSize, _ body: (UIGraphicsImageRendererContext) -> Void) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = false
        return UIGraphicsImageRenderer(size: size, format: format).image { context in
            body(context)
        }
    }

    private static func bytes(of image: CGImage) -> [UInt8] {
        let width = image.width
        let height = image.height
        var data = [UInt8](repeating: 0, count: width * height * 4)
        guard let context = CGContext(
            data: &data,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: width * 4,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return data }
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return data
    }

    private static func makeImage(from bytes: [UInt8], width: Int, height: Int) -> UIImage? {
        var copy = bytes
        guard let context = CGContext(
            data: &copy,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: width * 4,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ), let cgImage = context.makeImage() else { return nil }
        return UIImage(cgImage: cgImage, scale: 1, orientation: .up)
    }

    private static func cacheDirectory() -> URL {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("geeknative-image-manipulator", isDirectory: true)
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        return base
    }
}

private func envelope(ok value: Any) -> String {
    let data = try? JSONSerialization.data(withJSONObject: ["ok": true, "data": value])
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode image manipulator"}"#
}

private func envelope(error code: String, message: String) -> String {
    let body: [String: Any] = ["ok": false, "code": code, "message": message]
    let data = try? JSONSerialization.data(withJSONObject: body)
    return data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"ok":false,"code":"internal","message":"Could not encode image manipulator error"}"#
}
