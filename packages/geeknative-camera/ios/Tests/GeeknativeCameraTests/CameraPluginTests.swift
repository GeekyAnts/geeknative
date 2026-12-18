import UIKit
import Vision
import XCTest
@testable import GeeknativeCamera

final class CameraPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try await json(CameraPlugin.invoke(method: "nope", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("nope") == true)
    }

    func testGetPermissionIsOneOfTheKnownStates() async throws {
        let body = try await json(CameraPlugin.invoke(method: "get_permission", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, true)
        let state = body["data"] as? String
        XCTAssertTrue(["granted", "denied", "undetermined"].contains(state))
    }

    func testCaptureWithoutACameraIsUnavailable() async throws {
        CameraAvailability.overrideAvailable = false
        defer { CameraAvailability.overrideAvailable = nil }
        let body = try await json(CameraPlugin.invoke(method: "capture_photo", payloadJson: #"{"facing":"front"}"#))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "camera_unavailable")
        XCTAssertEqual(body["message"] as? String, "No camera is available")
    }

    func testRecordWithoutACameraIsUnavailable() async throws {
        CameraAvailability.overrideAvailable = false
        defer { CameraAvailability.overrideAvailable = nil }
        let body = try await json(CameraPlugin.invoke(method: "record_video", payloadJson: #"{"facing":"back","max_duration_seconds":10,"quality":"high"}"#))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "camera_unavailable")
    }

    func testScanWithoutACameraIsUnavailable() async throws {
        CameraAvailability.overrideAvailable = false
        defer { CameraAvailability.overrideAvailable = nil }
        let body = try await json(CameraPlugin.invoke(method: "scan_barcode", payloadJson: #"{"facing":"back","types":["qr"]}"#))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "camera_unavailable")
    }

    func testAnUnknownBarcodeTypeIsRejected() async throws {
        let body = try await json(CameraPlugin.invoke(method: "scan_barcode", payloadJson: #"{"facing":"back","types":["nope"]}"#))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_payload")
    }

    func testBarcodeTypeNames() {
        XCTAssertEqual(barcodeType(.qr), "qr")
        XCTAssertEqual(barcodeType(.ean13), "ean13")
        XCTAssertEqual(barcodeType(.dataMatrix), "data_matrix")
        XCTAssertNil(barcodeSymbology("nope"))
    }

    func testJpegPhotoKeepsTheUprightSize() throws {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let image = UIGraphicsImageRenderer(size: CGSize(width: 4, height: 6), format: format).image { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 4, height: 6))
        }
        let sideways = UIImage(cgImage: image.cgImage!, scale: 1, orientation: .right)
        let photo = try jpegPhoto(sideways)
        XCTAssertEqual(photo["mime_type"] as? String, "image/jpeg")
        XCTAssertEqual(photo["width"] as? Int, Int((sideways.size.width * sideways.scale).rounded()))
        XCTAssertEqual(photo["height"] as? Int, Int((sideways.size.height * sideways.scale).rounded()))
        let base64 = try XCTUnwrap(photo["base64"] as? String)
        let bytes = try XCTUnwrap(Data(base64Encoded: base64))
        XCTAssertEqual([UInt8](bytes.prefix(2)), [0xFF, 0xD8])
    }

    func testJpegPhotoRejectsAnEmptyImage() {
        XCTAssertThrowsError(try jpegPhoto(UIImage())) { error in
            let camera = error as? CameraError
            XCTAssertEqual(camera?.code, "camera_unavailable")
        }
    }

    private func json(_ raw: String) throws -> [String: Any] {
        let data = try XCTUnwrap(raw.data(using: .utf8))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }
}
