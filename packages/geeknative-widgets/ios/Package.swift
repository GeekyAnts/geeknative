// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-widgets",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeWidgets", targets: ["GeeknativeWidgets"]),
    ],
    targets: [
        .target(name: "GeeknativeWidgets"),
        .testTarget(name: "GeeknativeWidgetsTests", dependencies: ["GeeknativeWidgets"]),
    ]
)
