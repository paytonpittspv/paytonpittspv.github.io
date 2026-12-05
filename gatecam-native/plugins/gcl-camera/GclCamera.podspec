Pod::Spec.new do |s|
  s.name = 'GclCamera'
  s.version = '1.0.0'
  s.summary = 'GateCamLive high-speed camera'
  s.license = 'UNLICENSED'
  s.homepage = 'https://paytonpittspv.github.io/gatecam/'
  s.author = 'Payton Pitts'
  s.source = { :git => 'https://github.com/paytonpittspv/paytonpittspv.github.io.git', :tag => s.version.to_s }
  s.source_files = 'ios/Sources/**/*.{swift,h,m}'
  s.ios.deployment_target = '14.0'
  s.dependency 'Capacitor'
  s.swift_version = '5.1'
end
