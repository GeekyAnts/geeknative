// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "geeknative-contacts",
    platforms: [.iOS(.v17)],
    products: [
        .library(name: "GeeknativeContacts", targets: ["GeeknativeContacts"]),
    ],
    targets: [
        .target(
            name: "GeeknativeContacts",
            linkerSettings: [
                .linkedFramework("Contacts"),
                .linkedFramework("ContactsUI"),
            ]
        ),
        .testTarget(name: "GeeknativeContactsTests", dependencies: ["GeeknativeContacts"]),
    ]
)
