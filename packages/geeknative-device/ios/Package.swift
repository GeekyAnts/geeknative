// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-device",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeDevice", targets: ["GeeknativeDevice"]),
    ],
    targets: [
        .target(name: "GeeknativeDevice"),
        .testTarget(name: "GeeknativeDeviceTests", dependencies: ["GeeknativeDevice"]),
    ]
)
