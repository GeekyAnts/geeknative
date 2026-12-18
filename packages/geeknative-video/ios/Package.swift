// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-video",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeVideo", targets: ["GeeknativeVideo"]),
    ],
    targets: [
        .target(
            name: "GeeknativeVideo",
            linkerSettings: [
                .linkedFramework("AVFoundation"),
            ]
        ),
        .testTarget(name: "GeeknativeVideoTests", dependencies: ["GeeknativeVideo"]),
    ]
)
