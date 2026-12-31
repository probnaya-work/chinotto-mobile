#!/usr/bin/env ruby
# UIKit tests against the same source compiled into Chinotto. Requires a Mac/iOS Simulator.
require 'xcodeproj'
require 'tmpdir'
require 'pathname'

root = File.expand_path('..', __dir__)
pods = File.expand_path(ARGV.fetch(0, File.join(root, 'ios/Pods')))
device = ARGV.fetch(1)
frameworks = [
  File.join(pods, 'React-Core-prebuilt/React.xcframework/ios-arm64_x86_64-simulator'),
  File.join(pods, 'ReactNativeDependencies/framework/packages/react-native/ReactNativeDependencies.xcframework/ios-arm64_x86_64-simulator'),
  File.join(pods, 'hermes-engine/destroot/Library/Frameworks/universal/hermesvm.xcframework/ios-arm64_x86_64-simulator')
]
frameworks.each { |dir| abort "Missing native dependency: #{dir}" unless Dir.exist?(dir) }
Dir.mktmpdir('chinotto-linked-input-tests-') do |dir|
  project = Xcodeproj::Project.new(File.join(dir, 'LinkedTextInput.xcodeproj'))
  host = project.new_target(:application, 'LinkedTextTestHost', :ios, '16.4')
  host.add_file_references([project.main_group.new_file(File.join(root, 'ios/LinkedTextInputTests/TestHost.m'))])
  host.add_system_framework('UIKit')
  host.build_configurations.each do |config|
    config.build_settings.merge!({
      'PRODUCT_BUNDLE_IDENTIFIER' => 'app.chinotto.LinkedTextTestHost',
      'GENERATE_INFOPLIST_FILE' => 'YES', 'CLANG_ENABLE_OBJC_ARC' => 'YES',
      'CODE_SIGNING_ALLOWED' => 'NO', 'TARGETED_DEVICE_FAMILY' => '1',
      'INFOPLIST_KEY_UIApplicationSceneManifest_Generation' => 'YES'
    })
  end
  target = project.new_target(:unit_test_bundle, 'LinkedTextInputTests', :ios, '16.4')
  target.add_dependency(host)
  target.add_file_references([project.main_group.new_file(File.join(root, 'ios/LinkedTextInputTests/LinkedTextInputTests.m'))])
  target.add_system_framework('UIKit')
  frameworks.each do |path|
    framework = Dir.glob(File.join(path, '*.framework')).first
    target.frameworks_build_phase.add_file_reference(project.frameworks_group.new_file(framework))
  end
  target.build_configurations.each do |config|
    config.build_settings.merge!({
      'PRODUCT_BUNDLE_IDENTIFIER' => 'app.chinotto.LinkedTextInputTests',
      'GENERATE_INFOPLIST_FILE' => 'YES', 'CLANG_ENABLE_OBJC_ARC' => 'YES',
      'CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES' => 'YES',
      'TEST_HOST' => '$(BUILT_PRODUCTS_DIR)/LinkedTextTestHost.app/LinkedTextTestHost',
      'BUNDLE_LOADER' => '$(TEST_HOST)',
      'FRAMEWORK_SEARCH_PATHS' => frameworks, 'HEADER_SEARCH_PATHS' => [File.join(pods, 'Headers/Public/React-Core-prebuilt')],
      'LD_RUNPATH_SEARCH_PATHS' => ['$(inherited)', *frameworks], 'CODE_SIGNING_ALLOWED' => 'NO'
    })
  end
  project.save
  scheme = Xcodeproj::XCScheme.new
  scheme.add_build_target(target)
  scheme.add_build_target(host)
  scheme.add_test_target(target)
  scheme.save_as(project.path, 'LinkedTextInputTests')
  log = File.join(root, 'linked-text-native-tests.log')
  puts "Native test log: #{log}"
  ok = system('xcodebuild', 'test', '-project', project.path.to_s, '-scheme', 'LinkedTextInputTests',
    '-destination', "platform=iOS Simulator,id=#{device}", '-derivedDataPath', File.join(dir, 'DerivedData'),
    '-parallel-testing-enabled', 'NO', out: log, err: [:child, :out])
  puts File.readlines(log).grep(/error:|failed|passed|Executed|TEST SUCCEEDED|TEST FAILED/).last(30)
  exit(ok ? 0 : 1)
end
