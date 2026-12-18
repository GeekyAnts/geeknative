// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-camera",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeCamera", targets: ["GeeknativeCamera"]),
    ],
    targets: [
        .target(name: "GeeknativeCamera"),
        .testTarget(name: "GeeknativeCameraTests", dependencies: ["GeeknativeCamera"]),
    ]
)
