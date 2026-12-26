require "fileutils"
require "json"
require "xcodeproj"

abort "Usage: ruby transport.rb SIMULATOR_UDID NEW_OUTPUT_DIRECTORY [HOST_SCRIPT]" unless (2..3).cover?(ARGV.length)
sim, output, host = ARGV
host = File.expand_path(host || File.join(__dir__, "../host/transport.mjs"))
Dir.mkdir(output)
Dir.chdir(output)
sources = Dir[File.join(__dir__, "../../modules/filament-transport/ios/*.swift")]
sources.reject! { |file| File.basename(file) == "FilamentTransportModule.swift" }
sources << File.join(__dir__, "TransportTests.swift")
FileUtils.cp(sources, ".")

# Run in an isolated app sandbox so Keychain and the install marker have real simulator lifetimes.
File.write("Host.swift", <<~SWIFT)
  import UIKit
  @main final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
      options: UIScene.ConnectionOptions) -> UISceneConfiguration {
      let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
      configuration.delegateClass = SceneDelegate.self
      return configuration
    }
  }
  final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
      guard let scene = scene as? UIWindowScene else { return }
      window = UIWindow(windowScene: scene)
      window?.rootViewController = UIViewController()
      window?.makeKeyAndVisible()
    }
  }
SWIFT
project = Xcodeproj::Project.new("Transport.xcodeproj")
app = project.new_target(:application, "TransportHost", :ios, "16.4", nil, :swift)
tests = project.new_target(:unit_test_bundle, "TransportTests", :ios, "16.4", nil, :swift)
app.add_file_references([project.new_file("Host.swift")])
tests.add_file_references(sources.map { |file| project.new_file(File.basename(file)) })
tests.resources_build_phase.add_file_reference(project.new_file("Fixture.json"))
tests.add_dependency(app)
[app, tests].each do |target|
  target.build_configurations.each do |config|
    settings = config.build_settings
    settings["GENERATE_INFOPLIST_FILE"] = "YES"
    settings["PRODUCT_BUNDLE_IDENTIFIER"] = "com.filamentdev.test.#{target.name}"
    settings["SWIFT_VERSION"] = "5.0"
    settings["INFOPLIST_KEY_UIApplicationSceneManifest_Generation"] = "YES" if target == app
    if target == tests
      settings["TEST_HOST"] = "$(BUILT_PRODUCTS_DIR)/TransportHost.app/TransportHost"
      settings["BUNDLE_LOADER"] = "$(TEST_HOST)"
    end
  end
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(app, tests, launch_target: true)
scheme.save_as(project.path, tests.name)

IO.popen(["node", host]) do |server|
  begin
    info = JSON.parse(server.readline).slice("origin", "fingerprint", "spki")
    abort "Expected the local fixture" unless info.fetch("origin").match?(%r{\Ahttps://127\.0\.0\.1:\d+\z})
    File.write("Fixture.json", JSON.generate(info))
    passed = system("xcodebuild", "test", "-project", project.path.to_s, "-scheme", tests.name,
                    "-destination", "platform=iOS Simulator,id=#{sim}", "-jobs", "3",
                    "-parallel-testing-enabled", "NO", "-derivedDataPath", "DerivedData",
                    "-resultBundlePath", "Transport.xcresult")
  ensure
    Process.kill("TERM", server.pid)
    counts = JSON.parse(server.readline)
    puts JSON.generate(counts)
    abort "Unexpected host traffic" unless counts["redirectsFollowed"] == 0 && counts["requestsAfterReplacement"] == 0
    if passed
      abort "Unexpected claim or upgrade count" unless counts["claims"] == 3 && counts["upgrades"] == 2
    end
  end
  abort "Transport checks failed" unless passed
end
