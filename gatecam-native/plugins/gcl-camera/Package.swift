// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "GclCamera",
    platforms: [.iOS(.v16)],
    products: [
        .library(name: "GclCamera", targets: ["GCLCameraPlugin"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "../../node_modules/@capacitor/ios")
    ],
    targets: [
        .target(
            name: "GCLCameraPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios"),
                .product(name: "Cordova", package: "capacitor-ios")
            ],
            path: "ios/Sources/GCLCameraPlugin")
    ]
)
