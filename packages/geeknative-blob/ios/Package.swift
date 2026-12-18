// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-blob",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeBlob", targets: ["GeeknativeBlob"]),
    ],
    targets: [
        .target(name: "GeeknativeBlob"),
        .testTarget(name: "GeeknativeBlobTests", dependencies: ["GeeknativeBlob"]),
    ]
)
