// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "GeekNativeLocation",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeekNativeLocation", targets: ["GeekNativeLocation"]),
    ],
    targets: [
        .target(
            name: "GeekNativeLocation",
            dependencies: ["GeekNativeLocationFFI"]
        ),
        .binaryTarget(
            name: "GeekNativeLocationFFI",
            path: "GeekNativeLocationFFI.xcframework"
        ),
        .testTarget(
            name: "GeekNativeLocationTests",
            dependencies: ["GeekNativeLocation"]
        ),
    ]
)
