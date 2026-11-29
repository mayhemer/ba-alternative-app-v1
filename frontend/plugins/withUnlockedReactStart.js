// ── iOS: start React Native only once the phone's data can be read ─────────────
//
// iOS keeps an app's files and keychain locked until the phone is first unlocked
// after a restart (and the keychain whenever the phone is locked), yet it may
// start the app in the background before that: for the lock-screen card's
// background refresh (modules/now-card, BGAppRefreshTask), a background fetch, or
// prewarming. Expo's scene delegate starts React Native as soon as a scene
// connects, so the whole JS app booted off screen, could read none of its data,
// and showed the default edition with no picks and signed out when the user
// opened it later.
//
// This plugin replaces the generated SceneDelegate with one that defers starting
// React Native while protected data is unavailable, until iOS reports it
// available (the phone unlocked) or the scene comes to the foreground, whichever
// comes first. The JS side waits on its own as well (store/StorageGate,
// store/storageReadable), so a start that still finds the data locked keeps the
// splash up instead of opening on defaults.
//
// The card's background refresh is native (NowCardBackground.swift) and needs no
// JS, so deferring React Native does not hold it up.
//
// Replaces the whole file, and only the template's: a SceneDelegate that is not
// the bare template means something else edits it, which this plugin must not
// silently overwrite.

const fs = require('fs');
const path = require('path');
const { withDangerousMod, IOSConfig } = require('expo/config-plugins');

const TEMPLATE = /^internal import Expo\s+@objc\(SceneDelegate\)\s+class SceneDelegate: ExpoAppSceneDelegate \{\s+\/\/ Extension point for config plugins\.\s+\}\s*$/;

const MARKER = '// withUnlockedReactStart';

const SCENE_DELEGATE = `internal import Expo
import UIKit

${MARKER} (plugins/withUnlockedReactStart.js): React Native starts only once the
// phone's protected data can be read. iOS may connect the scene while the phone is
// still locked after a restart (a background launch); the app's files and keychain
// cannot be read then, and the JS app would boot on defaults.
@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {
  private var deferredStart: (() -> Void)?
  private var unlockObserver: NSObjectProtocol?

  override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    if UIApplication.shared.isProtectedDataAvailable {
      super.scene(scene, willConnectTo: session, options: connectionOptions)
      return
    }
    deferredStart = { [weak self] in
      self?.connect(scene, session, connectionOptions)
    }
    unlockObserver = NotificationCenter.default.addObserver(
      forName: UIApplication.protectedDataDidBecomeAvailableNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.startDeferred()
    }
  }

  override func sceneWillEnterForeground(_ scene: UIScene) {
    // The user opened the app before iOS reported the data available: start now.
    // The JS side keeps its splash up until it can read (store/StorageGate).
    startDeferred()
    super.sceneWillEnterForeground(scene)
  }

  override func sceneDidDisconnect(_ scene: UIScene) {
    stopWaiting()
    deferredStart = nil
    super.sceneDidDisconnect(scene)
  }

  private func connect(_ scene: UIScene, _ session: UISceneSession, _ options: UIScene.ConnectionOptions) {
    super.scene(scene, willConnectTo: session, options: options)
  }

  private func startDeferred() {
    stopWaiting()
    guard let start = deferredStart else {
      return
    }
    deferredStart = nil
    start()
  }

  private func stopWaiting() {
    if let observer = unlockObserver {
      NotificationCenter.default.removeObserver(observer)
      unlockObserver = nil
    }
  }
}
`;

function rewriteSceneDelegate(contents) {
  if (contents.includes(MARKER)) {
    return contents;
  }
  if (!TEMPLATE.test(contents)) {
    throw new Error(
      'withUnlockedReactStart: SceneDelegate.swift is not the bare Expo template; '
      + 'merge the deferred React Native start into it by hand.',
    );
  }
  return SCENE_DELEGATE;
}

module.exports = function withUnlockedReactStart(config) {
  return withDangerousMod(config, [
    'ios',
    async (cfg) => {
      const sourceRoot = IOSConfig.Paths.getSourceRoot(cfg.modRequest.projectRoot);
      const file = path.join(sourceRoot, 'SceneDelegate.swift');
      fs.writeFileSync(file, rewriteSceneDelegate(fs.readFileSync(file, 'utf8')));
      return cfg;
    },
  ]);
};

module.exports.rewriteSceneDelegate = rewriteSceneDelegate;
