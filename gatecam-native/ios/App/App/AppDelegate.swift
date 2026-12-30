import UIKit
import Capacitor

class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        keepVideosOutOfBackup()
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.keepVideosOutOfBackup()
        }
        return true
    }

    // Run videos stay on the device: the web view keeps them in folders named IndexedDB, which iCloud should skip.
    // Names, results and settings live elsewhere and are still backed up.
    private func keepVideosOutOfBackup() {
        guard let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first,
              let walker = FileManager.default.enumerator(at: library.appendingPathComponent("WebKit"), includingPropertiesForKeys: nil) else { return }
        for case var url as URL in walker where url.lastPathComponent == "IndexedDB" {
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? url.setResourceValues(values)
            walker.skipDescendants()
        }
    }

    func application(
        _ application: UIApplication,
        configurationForConnecting connectingSceneSession: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }

    func application(
        _ application: UIApplication,
        supportedInterfaceOrientationsFor window: UIWindow?
    ) -> UIInterfaceOrientationMask {
        ApplicationDelegateProxy.shared.application(application, supportedInterfaceOrientationsFor: window)
    }
}
