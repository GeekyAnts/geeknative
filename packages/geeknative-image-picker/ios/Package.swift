// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-image-picker",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeImagePicker", targets: ["GeeknativeImagePicker"]),
    ],
    targets: [
        .target(name: "GeeknativeImagePicker"),
        .testTarget(name: "GeeknativeImagePickerTests", dependencies: ["GeeknativeImagePicker"]),
    ]
)
