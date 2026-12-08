Pod::Spec.new do |s|
  s.name = 'AgentDeckLink'
  s.version = '0.1.0'
  s.summary = 'AgentDeck direct QUIC connection'
  s.description = s.summary
  s.license = { :type => 'MIT' }
  s.author = 'AgentDeck'
  s.homepage = 'https://usemono.dev'
  s.platforms = { :ios => '16.4' }
  s.source = { :git => 'https://github.com/aishwarya-sureshV/agentdeck.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.resource_bundles = { 'AgentDeckTranscriptAssets' => ['Resources/transcript-artwork.json'] }
  s.vendored_frameworks = 'AgentDeckLinkCore.xcframework'
  s.frameworks = 'Security', 'SystemConfiguration', 'UIKit', 'CoreText'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
