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
    ]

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
    public override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ServdeckRingerPlugin())
    }
}
