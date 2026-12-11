// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-maps",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeMaps", targets: ["GeeknativeMaps"]),
    ],
    targets: [
        .target(
            name: "GeeknativeMaps",
            linkerSettings: [
                .linkedFramework("MapKit"),
            ]
        ),
        .testTarget(name: "GeeknativeMapsTests", dependencies: ["GeeknativeMaps"]),
    ]
)
