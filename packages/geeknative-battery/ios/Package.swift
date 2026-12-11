// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-battery",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeBattery", targets: ["GeeknativeBattery"]),
    ],
    targets: [
        .target(name: "GeeknativeBattery"),
        .testTarget(name: "GeeknativeBatteryTests", dependencies: ["GeeknativeBattery"]),
    ]
)
