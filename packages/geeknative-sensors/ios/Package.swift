// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-sensors",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeSensors", targets: ["GeeknativeSensors"]),
    ],
    targets: [
        .target(name: "GeeknativeSensors"),
        .testTarget(name: "GeeknativeSensorsTests", dependencies: ["GeeknativeSensors"]),
    ]
)
