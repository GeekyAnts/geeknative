// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-brightness",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeBrightness", targets: ["GeeknativeBrightness"]),
    ],
    targets: [
        .target(name: "GeeknativeBrightness"),
        .testTarget(name: "GeeknativeBrightnessTests", dependencies: ["GeeknativeBrightness"]),
    ]
)
