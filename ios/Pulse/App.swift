import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let gate = Gate()
    private var curtain: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = gate
        self.window = window
        window.makeKeyAndVisible()

        // Separate window covers the picker or alert as well as the web view.
        let mask = UIWindow(windowScene: scene)
        mask.windowLevel = .normal + 1
        mask.rootViewController = UIViewController()
        mask.rootViewController?.view.backgroundColor = Gate.background
        curtain = mask
        receive(connectionOptions.urlContexts)
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        receive(contexts)
    }

    // Both cold and warm starts use the same one-shot inbox as App Intents.
    // Never use a caller-provided string as a URL to open or as a voice command.
    private func receive(_ contexts: Set<UIOpenURLContext>) {
        guard contexts.count == 1, let url = contexts.first?.url,
              let draft = LaunchDraft(url: url) else { return }
        Inbox.shared.offer(.launch(draft))
    }

    func sceneWillResignActive(_ scene: UIScene) {
        gate.resignActive()
        curtain?.isHidden = false
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        curtain?.isHidden = true
        gate.becameActive()
    }

    func sceneDidEnterBackground(_ scene: UIScene) { gate.lock() }
    func sceneDidDisconnect(_ scene: UIScene) { gate.lock() }
}
