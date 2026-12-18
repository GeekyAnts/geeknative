// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-media-library",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeMediaLibrary", targets: ["GeeknativeMediaLibrary"]),
    ],
    targets: [
        .target(name: "GeeknativeMediaLibrary"),
        .testTarget(name: "GeeknativeMediaLibraryTests", dependencies: ["GeeknativeMediaLibrary"]),
    ]
)
