import UIKit
import XCTest
@testable import GeeknativeImageManipulator

final class ImageManipulatorPluginTests: XCTestCase {
    func testUnknownMethodIsAnErrorEnvelope() async throws {
        let body = try json(await ImageManipulatorPlugin.invoke(method: "resize", payloadJson: "{}"))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "method_not_found")
        XCTAssertTrue((body["message"] as? String)?.contains("resize") == true)
    }

    func testAMissingFileIsAnInvalidSource() async throws {
        let body = try json(await ImageManipulatorPlugin.invoke(
            method: "manipulate",
            payloadJson: #"{"uri":"file:///missing.jpg","actions":[],"save":{"format":"png","compress":1}}"#
        ))
        XCTAssertEqual(body["ok"] as? Bool, false)
        XCTAssertEqual(body["code"] as? String, "invalid_source")
    }

    func testCropRotateAndFlipATwoByTwoImage() throws {
        let square = colored(width: 2, height: 2, pixels: [
            (0, 0, .red), (1, 0, .blue), (0, 1, .green), (1, 1, .white),
        ])
        let cropped = try ImageTransforms.crop(square, action: ["origin_x": 1, "origin_y": 0, "width": 1, "height": 1])
        XCTAssertEqual(cropped.size, CGSize(width: 1, height: 1))
        assertColor(pixel(cropped, x: 0, y: 0), 0, 0, 255)

        let wide = colored(width: 2, height: 1, pixels: [(0, 0, .red), (1, 0, .blue)])
        let turned = try ImageTransforms.rotate(wide, degrees: 90)
        XCTAssertEqual(turned.size, CGSize(width: 1, height: 2))
        assertColor(pixel(turned, x: 0, y: 0), 255, 0, 0)
        assertColor(pixel(turned, x: 0, y: 1), 0, 0, 255)

        let flipped = try ImageTransforms.flip(wide, axis: "horizontal")
        assertColor(pixel(flipped, x: 0, y: 0), 0, 0, 255)
        assertColor(pixel(flipped, x: 1, y: 0), 255, 0, 0)
    }

    func testACropThatLeavesTheImageIsInvalidCrop() {
        let square = colored(width: 2, height: 2, pixels: [(0, 0, .red)])
        XCTAssertThrowsError(try ImageTransforms.apply(square, actions: [["op": "crop", "origin_x": 1, "origin_y": 1, "width": 2, "height": 1]])) { error in
            let failure = error as? ManipulateError
            XCTAssertEqual(failure?.code, "invalid_crop")
        }
    }
}

private func colored(width: Int, height: Int, pixels: [(Int, Int, UIColor)]) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: width, height: height), format: format)
    return renderer.image { _ in
        UIColor.black.setFill()
        UIRectFill(CGRect(x: 0, y: 0, width: width, height: height))
        for (x, y, color) in pixels {
            color.setFill()
            UIRectFill(CGRect(x: x, y: y, width: 1, height: 1))
        }
    }
}

private func assertColor(_ sample: (UInt8, UInt8, UInt8)?, _ red: UInt8, _ green: UInt8, _ blue: UInt8, file: StaticString = #filePath, line: UInt = #line) {
    XCTAssertEqual(sample?.0, red, file: file, line: line)
    XCTAssertEqual(sample?.1, green, file: file, line: line)
    XCTAssertEqual(sample?.2, blue, file: file, line: line)
}

private func pixel(_ image: UIImage, x: Int, y: Int) -> (UInt8, UInt8, UInt8)? {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    let sample = UIGraphicsImageRenderer(size: CGSize(width: 1, height: 1), format: format).image { _ in
        image.draw(at: CGPoint(x: -x, y: -y))
    }
    guard let cgImage = sample.cgImage else { return nil }
    var data = [UInt8](repeating: 0, count: 4)
    guard let context = CGContext(
        data: &data,
        width: 1,
        height: 1,
        bitsPerComponent: 8,
        bytesPerRow: 4,
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return nil }
    context.draw(cgImage, in: CGRect(x: 0, y: 0, width: 1, height: 1))
    return (data[0], data[1], data[2])
}

private func json(_ raw: String) throws -> [String: Any] {
    let data = try XCTUnwrap(raw.data(using: .utf8))
    return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
}
