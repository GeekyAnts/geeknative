// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-keep-awake",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeKeepAwake", targets: ["GeeknativeKeepAwake"]),
    ],
    targets: [
        .target(name: "GeeknativeKeepAwake"),
        .testTarget(name: "GeeknativeKeepAwakeTests", dependencies: ["GeeknativeKeepAwake"]),
    ]
)
