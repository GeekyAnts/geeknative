// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-screen-capture",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeScreenCapture", targets: ["GeeknativeScreenCapture"]),
    ],
    targets: [
        .target(name: "GeeknativeScreenCapture"),
        .testTarget(name: "GeeknativeScreenCaptureTests", dependencies: ["GeeknativeScreenCapture"]),
    ]
)
