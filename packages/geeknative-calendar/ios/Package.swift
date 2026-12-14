// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-calendar",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeCalendar", targets: ["GeeknativeCalendar"]),
    ],
    targets: [
        .target(
            name: "GeeknativeCalendar",
            linkerSettings: [
                .linkedFramework("EventKit"),
                .linkedFramework("EventKitUI"),
            ]
        ),
        .testTarget(name: "GeeknativeCalendarTests", dependencies: ["GeeknativeCalendar"]),
    ]
)
