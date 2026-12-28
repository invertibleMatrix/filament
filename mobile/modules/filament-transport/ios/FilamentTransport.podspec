Pod::Spec.new do |s|
  s.name = 'FilamentTransport'
  s.version = '0.1.0'
  s.summary = 'Native connections for Filament mobile'
  s.license = 'Apache-2.0'
  s.author = 'Filament'
  s.homepage = 'https://github.com/invertibleMatrix/filament'
  s.source = { git: 'https://github.com/invertibleMatrix/filament.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
