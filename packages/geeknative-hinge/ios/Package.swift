// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-hinge",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeHinge", targets: ["GeeknativeHinge"]),
    ],
    targets: [
        .target(name: "GeeknativeHinge"),
        .testTarget(name: "GeeknativeHingeTests", dependencies: ["GeeknativeHinge"]),
    ]
)
