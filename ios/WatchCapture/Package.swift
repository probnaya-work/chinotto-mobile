// swift-tools-version: 5.9
import PackageDescription

// Tests use the same Foundation-only sources compiled into the native app.
let package = Package(
  name: "WatchCaptureCore",
  platforms: [.macOS(.v13), .iOS(.v17), .watchOS(.v10)],
  targets: [
    .target(
      name: "WatchCaptureCore",
      path: ".",
      exclude: ["Tests", "WatchMark.swift"],
      sources: ["WatchCaptureSpool.swift", "WatchTransferRetry.swift"]
    ),
    .testTarget(name: "WatchCaptureCoreTests", dependencies: ["WatchCaptureCore"], path: "Tests"),
  ]
)
