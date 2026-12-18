// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-file-system",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeFileSystem", targets: ["GeeknativeFileSystem"]),
    ],
    targets: [
        .target(name: "GeeknativeFileSystem"),
        .testTarget(name: "GeeknativeFileSystemTests", dependencies: ["GeeknativeFileSystem"]),
    ]
)
