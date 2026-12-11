// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-sqlite",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeSqlite", targets: ["GeeknativeSqlite"]),
    ],
    targets: [
        .target(
            name: "GeeknativeSqlite",
            linkerSettings: [.linkedLibrary("sqlite3")]
        ),
        .testTarget(name: "GeeknativeSqliteTests", dependencies: ["GeeknativeSqlite"]),
    ]
)
