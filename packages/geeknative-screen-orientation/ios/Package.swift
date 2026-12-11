// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-screen-orientation",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeScreenOrientation", targets: ["GeeknativeScreenOrientation"]),
    ],
    targets: [
        .target(name: "GeeknativeScreenOrientation"),
        .testTarget(name: "GeeknativeScreenOrientationTests", dependencies: ["GeeknativeScreenOrientation"]),
    ]
)
