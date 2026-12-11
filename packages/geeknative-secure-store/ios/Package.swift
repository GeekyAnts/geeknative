// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-secure-store",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeSecureStore", targets: ["GeeknativeSecureStore"]),
    ],
    targets: [
        .target(name: "GeeknativeSecureStore"),
        .testTarget(name: "GeeknativeSecureStoreTests", dependencies: ["GeeknativeSecureStore"]),
    ]
)
