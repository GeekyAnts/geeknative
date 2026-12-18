// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-document-picker",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeDocumentPicker", targets: ["GeeknativeDocumentPicker"]),
    ],
    targets: [
        .target(name: "GeeknativeDocumentPicker"),
        .testTarget(name: "GeeknativeDocumentPickerTests", dependencies: ["GeeknativeDocumentPicker"]),
    ]
)
