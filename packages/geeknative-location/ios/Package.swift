// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-location",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeLocation", targets: ["GeeknativeLocation"]),
    ],
    targets: [
        .target(name: "GeeknativeLocation"),
        .testTarget(name: "GeeknativeLocationTests", dependencies: ["GeeknativeLocation"]),
    ]
)
