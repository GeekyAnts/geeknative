// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-sms",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeSms", targets: ["GeeknativeSms"]),
    ],
    targets: [
        .target(
            name: "GeeknativeSms",
            linkerSettings: [
                .linkedFramework("MessageUI"),
            ]
        ),
        .testTarget(name: "GeeknativeSmsTests", dependencies: ["GeeknativeSms"]),
    ]
)
