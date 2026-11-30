import AVFoundation
import AudioToolbox
import Capacitor
import Foundation
import UIKit

@objc(ServdeckRingerPlugin)
public class ServdeckRingerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ServdeckRingerPlugin"
    public let jsName = "ServdeckRinger"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "startRing", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopRing", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startShiftService", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopShiftService", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "syncSilencedKeys", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getHandledCallIds", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getMobileReadiness", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestUnrestrictedBattery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestFullScreenCallPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setServerUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getServerConfig", returnType: CAPPluginReturnPromise),
    ]

    static let serverUrlKey = "servdeck_server_url"
    private var audioPlayer: AVAudioPlayer?
    private var vibrateTimer: Timer?

    @objc public func startRing(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.startLoopingAudio()
            self.startVibrationLoop()
            call.resolve()
        }
    }

    @objc public func stopRing(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.stopLoopingAudio()
            self.stopVibrationLoop()
            call.resolve()
        }
    }

    @objc public func startShiftService(_ call: CAPPluginCall) {
        // iOS does not allow indefinite data-sync background services; keep-awake + LocalNotifications handle alerts.
        call.resolve(["started": false, "reason": "ios_not_supported"])
    }

    @objc public func stopShiftService(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc public func syncSilencedKeys(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc public func getHandledCallIds(_ call: CAPPluginCall) {
        call.resolve(["ids": []])
    }

    @objc public func requestUnrestrictedBattery(_ call: CAPPluginCall) {
        call.resolve(["ignoring": true])
    }

    @objc public func getMobileReadiness(_ call: CAPPluginCall) {
        call.resolve(["batteryUnrestricted": true, "fullScreenCallAllowed": true])
    }

    @objc public func requestFullScreenCallPermission(_ call: CAPPluginCall) {
        call.resolve(["allowed": true])
    }

    @objc public func setServerUrl(_ call: CAPPluginCall) {
        let raw = (call.getString("url") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !raw.isEmpty && !raw.hasPrefix("https://") && !raw.hasPrefix("http://") {
            call.reject("Server URL must start with http:// or https://")
            return
        }
        if raw.isEmpty {
            UserDefaults.standard.removeObject(forKey: Self.serverUrlKey)
        } else {
            let trimmed = raw.replacingOccurrences(of: "/+$", with: "", options: .regularExpression)
            UserDefaults.standard.set(trimmed, forKey: Self.serverUrlKey)
        }
        call.resolve()
        DispatchQueue.main.async {
            guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
                  let delegate = scene.delegate as? SceneDelegate,
                  let window = delegate.window
            else { return }
            window.rootViewController = ServdeckViewController()
            window.makeKeyAndVisible()
        }
    }

    @objc public func getServerConfig(_ call: CAPPluginCall) {
        let saved = UserDefaults.standard.string(forKey: Self.serverUrlKey) ?? ""
        let configured = bridge?.config.serverURL ?? ""
        call.resolve([
            "serverUrl": configured,
            "savedServerUrl": saved,
            "isNative": true,
        ])
    }

    private func startLoopingAudio() {
        if let player = audioPlayer {
            if !player.isPlaying {
                player.play()
            }
            return
        }
        guard let url = Bundle.main.url(forResource: "servdeck_ring", withExtension: "wav") else { return }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, options: [.mixWithOthers])
            try session.setActive(true)
            let player = try AVAudioPlayer(contentsOf: url)
            player.numberOfLoops = -1
            player.volume = 1.0
            player.prepareToPlay()
            player.play()
            audioPlayer = player
        } catch {
            audioPlayer = nil
        }
    }

    private func stopLoopingAudio() {
        audioPlayer?.stop()
        audioPlayer = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func startVibrationLoop() {
        if vibrateTimer != nil { return }
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        vibrateTimer = Timer.scheduledTimer(withTimeInterval: 2.4, repeats: true) { _ in
            AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
        }
    }

    private func stopVibrationLoop() {
        vibrateTimer?.invalidate()
        vibrateTimer = nil
    }
}

public class ServdeckViewController: CAPBridgeViewController {
    public override func instanceDescriptor() -> InstanceDescriptor {
        let descriptor = super.instanceDescriptor()
        if descriptor.serverURL == nil,
           let saved = UserDefaults.standard.string(forKey: ServdeckRingerPlugin.serverUrlKey),
           !saved.isEmpty
        {
            descriptor.serverURL = saved
            descriptor.errorPath = "offline.html"
        }
        return descriptor
    }

    public override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ServdeckRingerPlugin())
    }
}
