# Run inside an empty temporary directory with this script's absolute path.
require 'xcodeproj'
require 'fileutils'

project = Xcodeproj::Project.new('BillingQA.xcodeproj')
host = project.new_target(:application, 'BillingQA', :ios, '17.0')
tests = project.new_target(:unit_test_bundle, 'SubscriptionTests', :ios, '17.0')
tests.add_dependency(host)
File.write('QA.swift', "import SwiftUI\n@main struct QA: App { var body: some Scene { WindowGroup { Text(\"Chinotto StoreKit QA\") } } }\n")
FileUtils.cp(File.join(__dir__, 'SubscriptionTests.swift'), '.')
FileUtils.cp(File.join(__dir__, '../../ios/Chinotto.storekit'), '.')
host.add_file_references([project.main_group.new_file('QA.swift')])
tests.add_file_references([project.main_group.new_file('SubscriptionTests.swift')])
config = project.main_group.new_file('Chinotto.storekit')
[host, tests].each do |target|
  target.resources_build_phase.add_file_reference(config)
  target.build_configurations.each do |build|
    build.build_settings.merge!('GENERATE_INFOPLIST_FILE' => 'YES',
      'PRODUCT_BUNDLE_IDENTIFIER' => "com.chinotto.qa.#{target.name.downcase}",
      'SWIFT_VERSION' => '5.0', 'CODE_SIGNING_ALLOWED' => 'NO')
    next unless target == tests
    build.build_settings['TEST_HOST'] = '$(BUILT_PRODUCTS_DIR)/BillingQA.app/BillingQA'
    build.build_settings['BUNDLE_LOADER'] = '$(TEST_HOST)'
  end
end
project.save
scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(host, tests)
scheme.save_as(project.path, 'BillingQA', true)
scheme_path = 'BillingQA.xcodeproj/xcshareddata/xcschemes/BillingQA.xcscheme'
xml = File.read(scheme_path)
xml.sub!('</LaunchAction>', '<StoreKitConfigurationFileReference identifier="../../Chinotto.storekit"></StoreKitConfigurationFileReference></LaunchAction>')
File.write(scheme_path, xml)
