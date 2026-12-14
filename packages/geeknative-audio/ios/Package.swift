// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-audio",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeAudio", targets: ["GeeknativeAudio"]),
    ],
    targets: [
        .target(name: "GeeknativeAudio"),
        .testTarget(name: "GeeknativeAudioTests", dependencies: ["GeeknativeAudio"]),
    ]
)
