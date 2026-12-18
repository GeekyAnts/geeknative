// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-localization",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeLocalization", targets: ["GeeknativeLocalization"]),
    ],
    targets: [
        .target(name: "GeeknativeLocalization"),
        .testTarget(name: "GeeknativeLocalizationTests", dependencies: ["GeeknativeLocalization"]),
    ]
)
