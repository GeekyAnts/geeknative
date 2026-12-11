// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-speech",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeSpeech", targets: ["GeeknativeSpeech"]),
    ],
    targets: [
        .target(
            name: "GeeknativeSpeech",
            linkerSettings: [
                .linkedFramework("AVFoundation"),
            ]
        ),
        .testTarget(name: "GeeknativeSpeechTests", dependencies: ["GeeknativeSpeech"]),
    ]
)
