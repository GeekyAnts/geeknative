// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-clipboard",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeClipboard", targets: ["GeeknativeClipboard"]),
    ],
    targets: [
        .target(name: "GeeknativeClipboard"),
        .testTarget(name: "GeeknativeClipboardTests", dependencies: ["GeeknativeClipboard"]),
    ]
)
