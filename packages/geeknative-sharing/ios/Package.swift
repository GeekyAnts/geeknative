// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-sharing",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeSharing", targets: ["GeeknativeSharing"]),
    ],
    targets: [
        .target(name: "GeeknativeSharing"),
        .testTarget(name: "GeeknativeSharingTests", dependencies: ["GeeknativeSharing"]),
    ]
)
