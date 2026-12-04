// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "GeekNativeLocation",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "GeekNativeLocation", targets: ["GeekNativeLocation"]),
    ],
    targets: [
        .target(
            name: "GeekNativeLocation"
        ),
        .testTarget(
            name: "GeekNativeLocationTests",
            dependencies: ["GeekNativeLocation"]
        ),
    ]
)
