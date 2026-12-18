// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-analytics",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeAnalytics", targets: ["GeeknativeAnalytics"]),
    ],
    dependencies: [
        .package(url: "https://github.com/firebase/firebase-ios-sdk", from: "12.0.0"),
    ],
    targets: [
        .target(
            name: "GeeknativeAnalytics",
            dependencies: [
                .product(name: "FirebaseAnalytics", package: "firebase-ios-sdk"),
            ]
        ),
        .testTarget(name: "GeeknativeAnalyticsTests", dependencies: ["GeeknativeAnalytics"]),
    ]
)
