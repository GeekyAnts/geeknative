// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-crypto",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeCrypto", targets: ["GeeknativeCrypto"]),
    ],
    targets: [
        .target(name: "GeeknativeCrypto"),
        .testTarget(name: "GeeknativeCryptoTests", dependencies: ["GeeknativeCrypto"]),
    ]
)
