// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-image-manipulator",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeImageManipulator", targets: ["GeeknativeImageManipulator"]),
    ],
    targets: [
        .target(name: "GeeknativeImageManipulator"),
        .testTarget(name: "GeeknativeImageManipulatorTests", dependencies: ["GeeknativeImageManipulator"]),
    ]
)
