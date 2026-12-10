// swift-tools-version: 5.9
import PackageDescription

// Rewritten by `geeknative add-package`. The Xcode project links this local package once.
let package = Package(
    name: "GeeknativePackages",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativePackages", targets: ["GeeknativePackages"]),
    ],
    dependencies: [

    ],
    targets: [
        .target(
            name: "GeeknativePackages",
            dependencies: [

            ]
        ),
    ]
)
