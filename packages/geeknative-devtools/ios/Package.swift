// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-devtools",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeDevTools", targets: ["GeeknativeDevTools"]),
    ],
    targets: [
        .target(name: "GeeknativeDevTools"),
        .testTarget(name: "GeeknativeDevToolsTests", dependencies: ["GeeknativeDevTools"]),
    ]
)
