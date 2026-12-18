// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-haptic",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeHaptic", targets: ["GeeknativeHaptic"]),
    ],
    targets: [
        .target(name: "GeeknativeHaptic"),
        .testTarget(name: "GeeknativeHapticTests", dependencies: ["GeeknativeHaptic"]),
    ]
)
