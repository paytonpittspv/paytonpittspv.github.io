import Foundation
import Capacitor
import AVFoundation
import CoreMotion
import UIKit
import Photos
#if canImport(DeclaredAgeRange)
import DeclaredAgeRange
#endif

/// GateCamLive high-speed camera.
/// The web camera inside the app stops at about 60 fps. This plugin opens its own camera screen,
/// records one rep at the highest frame rate the lens allows (up to 240 fps), and hands the video
/// file back to the web app, which times it frame by frame.
///
/// JS: Capacitor.Plugins.GCLCamera
///   info()   -> { available, maxFps, lenses: { wide, ultra } }
///   record({ fps, lens: 'wide' | 'ultra', maxSec }) -> { path, webPath, fps, width, height, fov, pitch, roll, gravity }
///   focus({ lock, lens }), share({ b64, name, mime, save }), print({ name }) sideways({ on }), buzz()
///   age()    -> { status, lower?, upper? }
@objc(GCLCameraPlugin)
public class GCLCameraPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "GCLCameraPlugin"
    public let jsName = "GCLCamera"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "record", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "focus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sideways", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "buzz", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "age", returnType: CAPPluginReturnPromise)
    ]
    private var usualOrientations: [Int]?

    /// A short tap you can feel, when a name or a gate is picked. An iPad has no buzzer and does nothing.
    @objc func buzz(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            call.resolve()
        }
    }

    /// The user's age range from Apple, asked for only where the law makes apps ask (Texas and others).
    /// status: 'none' (no law applies here, or an iOS too old to say), 'shared' or 'notShared'.
    /// Nothing is saved here, and the web app keeps the answer in memory only.
    @objc func age(_ call: CAPPluginCall) {
        #if canImport(DeclaredAgeRange)
        guard #available(iOS 26.2, *) else { call.resolve(["status": "none"]); return }
        Task { @MainActor in
            do {
                let service = AgeRangeService.shared
                let mustAsk: Bool
                if #available(iOS 26.4, *) {
                    mustAsk = try await service.requiredRegulatoryFeatures.contains(.declaredAgeRangeRequired)
                } else {
                    mustAsk = try await service.isEligibleForAgeFeatures
                }
                guard mustAsk else { call.resolve(["status": "none"]); return }
                guard let vc = self.bridge?.viewController else { call.reject("Age check unavailable"); return }
                switch try await service.requestAgeRange(ageGates: 13, 16, 18, in: vc) {
                case let .sharing(range):
                    var out: [String: Any] = ["status": "shared"]
                    if let lower = range.lowerBound { out["lower"] = lower }
                    if let upper = range.upperBound {
                        // no lower bound means under the first gate, whether Apple writes that range's top as 12 or 13
                        out["upper"] = range.lowerBound == nil && upper == 13 ? 12 : upper
                    }
                    call.resolve(out)
                case .declinedSharing:
                    call.resolve(["status": "notShared"])
                @unknown default:
                    call.resolve(["status": "notShared"])
                }
            } catch {
                call.reject("Age check unavailable", nil, error)
            }
        }
        #else
        call.resolve(["status": "none"])
        #endif
    }

    /// Hold the screen sideways, either way up, while the camera is marking or timing. Works with rotation lock on.
    /// An iPad may refuse; the web app then asks for the turn itself.
    @objc func sideways(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController as? CAPBridgeViewController else { call.reject("No screen to turn"); return }
            if on {
                if self.usualOrientations == nil { self.usualOrientations = vc.supportedOrientations }
                vc.supportedOrientations = [UIInterfaceOrientation.landscapeLeft.rawValue, UIInterfaceOrientation.landscapeRight.rawValue]
            } else if let usual = self.usualOrientations {
                vc.supportedOrientations = usual
                self.usualOrientations = nil
            }
            // the bridge sits inside a SwiftUI window, so the window's own root is the one UIKit asks
            let root = vc.view.window?.rootViewController ?? vc
            root.setNeedsUpdateOfSupportedInterfaceOrientations()
            vc.setNeedsUpdateOfSupportedInterfaceOrientations()
            if on, let scene = vc.view.window?.windowScene {
                scene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscape)) { _ in }
            }
            call.resolve()
        }
    }

    /// Print the page on screen (window.print() does nothing inside an app). Resolves when the print sheet closes.
    @objc func print(_ call: CAPPluginCall) {
        let name = call.getString("name") ?? "GateCamLive report"
        DispatchQueue.main.async {
            guard let web = self.bridge?.webView, UIPrintInteractionController.isPrintingAvailable else {
                call.reject("Printing isn't available on this device"); return
            }
            let info = UIPrintInfo(dictionary: nil)
            info.outputType = .general
            info.jobName = name
            let pc = UIPrintInteractionController.shared
            pc.printInfo = info
            pc.printFormatter = web.viewPrintFormatter()
            let done: UIPrintInteractionController.CompletionHandler = { _, _, err in
                if let err = err { call.reject(err.localizedDescription) } else { call.resolve() }
            }
            if UIDevice.current.userInterfaceIdiom == .pad {
                pc.present(from: CGRect(x: web.bounds.midX, y: web.bounds.midY, width: 1, height: 1), in: web, animated: true, completionHandler: done)
            } else {
                pc.present(animated: true, completionHandler: done)
            }
        }
    }

    /// Share or save a file the web app made (a share card image or a clip).
    /// share({ b64, name, mime, save }) -> { completed, activity? } or { saved: true }
    /// save: true puts it straight into Photos; otherwise the share sheet opens (Instagram, Messages, Save Image…).
    @objc func share(_ call: CAPPluginCall) {
        guard let b64 = call.getString("b64"), let data = Data(base64Encoded: b64) else { call.reject("Nothing to share"); return }
        let name = call.getString("name") ?? "GateCamLive"
        let mime = call.getString("mime") ?? "image/png"
        let save = call.getBool("save") ?? false
        let isImage = mime.hasPrefix("image/")
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do { try? FileManager.default.removeItem(at: url); try data.write(to: url) } catch { call.reject("Couldn't write the file"); return }

        if save {
            PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
                guard status == .authorized || status == .limited else { call.reject("Photos access is off. Turn it on in Settings › GateCamLive › Photos."); return }
                PHPhotoLibrary.shared().performChanges({
                    if isImage { PHAssetChangeRequest.creationRequestForAssetFromImage(atFileURL: url) }
                    else { PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: url) }
                }) { ok, err in
                    if ok { call.resolve(["saved": true]) } else { call.reject(err?.localizedDescription ?? "Couldn't save to Photos") }
                }
            }
            return
        }

        DispatchQueue.main.async {
            guard let host = self.bridge?.viewController else { call.reject("No screen to share from"); return }
            // an image goes in as a picture so Instagram (post and story) shows up in the sheet
            let item: Any = isImage ? (UIImage(data: data) ?? url) : url
            let vc = UIActivityViewController(activityItems: [item], applicationActivities: nil)
            vc.completionWithItemsHandler = { activity, completed, _, err in
                if let err = err { call.reject(err.localizedDescription); return }
                var out: [String: Any] = ["completed": completed]
                if let a = activity { out["activity"] = a.rawValue }
                call.resolve(out)
            }
            if let pop = vc.popoverPresentationController {   // iPad: anchor the sheet near the middle of the screen
                pop.sourceView = host.view
                pop.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.midY, width: 1, height: 1)
                pop.permittedArrowDirections = []
            }
            host.present(vc, animated: true)
        }
    }

    /// Focus once on the middle of the picture and hold it there (lock: true), or go back to continuous autofocus.
    /// Focus is a setting on the camera itself, so it also holds for the live camera the web view is using.
    @objc func focus(_ call: CAPPluginCall) {
        let lock = call.getBool("lock") ?? true
        let lens = call.getString("lens") ?? "wide"
        guard let d = GCLRecorderViewController.device(for: lens) ?? GCLRecorderViewController.device(for: "wide") else {
            call.reject("No back camera found"); return
        }
        do {
            try d.lockForConfiguration()
            if lock {
                if d.isFocusPointOfInterestSupported { d.focusPointOfInterest = CGPoint(x: 0.5, y: 0.5) }
                if d.isSmoothAutoFocusSupported { d.isSmoothAutoFocusEnabled = false }
                // autoFocus focuses once, then stays locked
                if d.isFocusModeSupported(.autoFocus) { d.focusMode = .autoFocus }
                else if d.isFocusModeSupported(.locked) { d.focusMode = .locked }
                else { d.unlockForConfiguration(); call.reject("This camera can't lock focus"); return }
            } else if d.isFocusModeSupported(.continuousAutoFocus) {
                d.focusMode = .continuousAutoFocus
            }
            d.unlockForConfiguration()
            call.resolve(["locked": lock, "lens": lens])
        } catch {
            call.reject("Couldn't change focus: \(error.localizedDescription)")
        }
    }

    @objc func info(_ call: CAPPluginCall) {
        var lenses: [String: Any] = [:]
        var best = 0
        for lens in ["wide", "ultra"] {
            if let d = GCLRecorderViewController.device(for: lens),
               let pick = GCLRecorderViewController.bestFormat(d, fps: 240) {
                lenses[lens] = Int(pick.fps.rounded())
                best = max(best, Int(pick.fps.rounded()))
            }
        }
        call.resolve(["available": best > 0, "maxFps": best, "lenses": lenses])
    }

    @objc func record(_ call: CAPPluginCall) {
        let fps = call.getDouble("fps") ?? 240
        let lens = call.getString("lens") ?? "wide"
        let maxSec = call.getDouble("maxSec") ?? 30

        let open = {
            DispatchQueue.main.async {
                guard let host = self.bridge?.viewController else { call.reject("No screen to show the camera on"); return }
                let vc = GCLRecorderViewController()
                vc.wantFps = fps
                vc.lens = lens
                vc.maxSec = maxSec
                vc.modalPresentationStyle = .fullScreen
                vc.onDone = { [weak self] result in
                    switch result {
                    case .success(var out):
                        if let url = out["url"] as? URL {
                            out.removeValue(forKey: "url")
                            out["path"] = url.absoluteString
                            out["webPath"] = self?.bridge?.portablePath(fromLocalURL: url)?.absoluteString ?? url.absoluteString
                        }
                        call.resolve(out)
                    case .failure(let err):
                        call.reject(err.localizedDescription)
                    }
                }
                host.present(vc, animated: true)
            }
        }

        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            open()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { ok in
                if ok { open() } else { call.reject("Camera access was turned off") }
            }
        default:
            call.reject("Camera access is off. Turn it on in Settings > GateCamLive.")
        }
    }
}

struct GCLError: LocalizedError {
    let msg: String
    var errorDescription: String? { msg }
}

final class GCLRecorderViewController: UIViewController, AVCaptureFileOutputRecordingDelegate {
    var wantFps: Double = 240
    var lens = "wide"
    var maxSec: Double = 30
    var onDone: ((Result<[String: Any], Error>) -> Void)?

    private let session = AVCaptureSession()
    private let output = AVCaptureMovieFileOutput()
    private let queue = DispatchQueue(label: "gcl.camera")
    private var device: AVCaptureDevice?
    private var preview: AVCaptureVideoPreviewLayer!
    private var gotFps: Double = 0
    private var dims = CMVideoDimensions(width: 0, height: 0)
    private let motion = CMMotionManager()
    private var gravity: CMAcceleration?
    private var timer: Timer?
    private var startedAt: Date?
    private var done = false

    private let recBtn = UIButton(type: .custom)
    private let recDot = UIView()
    private let closeBtn = UIButton(type: .system)
    private let lensBtn = UIButton(type: .system)
    private let infoLbl = UILabel()
    private let timeLbl = UILabel()
    private let hintLbl = UILabel()

    // MARK: picking the camera and the fastest format

    static func device(for lens: String) -> AVCaptureDevice? {
        let type: AVCaptureDevice.DeviceType = lens == "ultra" ? .builtInUltraWideCamera : .builtInWideAngleCamera
        return AVCaptureDevice.default(type, for: .video, position: .back)
    }

    /// The format with the most frames per second (up to `fps`), then the biggest 16:9 picture up to 1080p.
    static func bestFormat(_ d: AVCaptureDevice, fps want: Double) -> (format: AVCaptureDevice.Format, fps: Double)? {
        var best: (f: AVCaptureDevice.Format, fps: Double, h: Int32, wide: Bool)?
        for f in d.formats {
            let dm = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
            if dm.height > 1080 || dm.height < 480 { continue }
            let sub = CMFormatDescriptionGetMediaSubType(f.formatDescription)
            if sub != kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange && sub != kCVPixelFormatType_420YpCbCr8BiPlanarFullRange { continue }
            let maxR = f.videoSupportedFrameRateRanges.map { $0.maxFrameRate }.max() ?? 0
            let r = min(maxR, want)
            let wide = abs(Double(dm.width) / Double(dm.height) - 16.0 / 9.0) < 0.02
            if let b = best {
                if r < b.fps - 0.5 { continue }
                if abs(r - b.fps) <= 0.5 {
                    if b.wide && !wide { continue }
                    if b.wide == wide && dm.height <= b.h { continue }
                }
            }
            best = (f, r, dm.height, wide)
        }
        return best.map { ($0.f, $0.fps) }
    }

    // MARK: screen

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        preview = AVCaptureVideoPreviewLayer(session: session)
        preview.videoGravity = .resizeAspect
        view.layer.addSublayer(preview)

        closeBtn.setTitle("Cancel", for: .normal)
        closeBtn.titleLabel?.font = .systemFont(ofSize: 17, weight: .semibold)
        closeBtn.tintColor = .white
        closeBtn.addTarget(self, action: #selector(cancelTap), for: .touchUpInside)

        lensBtn.titleLabel?.font = .systemFont(ofSize: 15, weight: .bold)
        lensBtn.tintColor = .white
        lensBtn.backgroundColor = UIColor(white: 0, alpha: 0.55)
        lensBtn.layer.cornerRadius = 18
        lensBtn.contentEdgeInsets = UIEdgeInsets(top: 8, left: 14, bottom: 8, right: 14)
        lensBtn.addTarget(self, action: #selector(lensTap), for: .touchUpInside)
        lensBtn.isHidden = GCLRecorderViewController.device(for: "ultra") == nil

        infoLbl.font = .monospacedDigitSystemFont(ofSize: 14, weight: .bold)
        infoLbl.textColor = .white
        infoLbl.backgroundColor = UIColor(white: 0, alpha: 0.55)
        infoLbl.layer.cornerRadius = 12
        infoLbl.clipsToBounds = true
        infoLbl.textAlignment = .center

        timeLbl.font = .monospacedDigitSystemFont(ofSize: 20, weight: .bold)
        timeLbl.textColor = .white
        timeLbl.textAlignment = .center
        timeLbl.isHidden = true

        hintLbl.font = .systemFont(ofSize: 15, weight: .semibold)
        hintLbl.textColor = .white
        hintLbl.numberOfLines = 2
        hintLbl.textAlignment = .center
        hintLbl.text = "Same spot as your perspective. Tap record, run the rep, tap stop."
        hintLbl.shadowColor = UIColor(white: 0, alpha: 0.8)
        hintLbl.shadowOffset = CGSize(width: 0, height: 1)

        recBtn.layer.cornerRadius = 38
        recBtn.layer.borderWidth = 5
        recBtn.layer.borderColor = UIColor.white.cgColor
        recBtn.accessibilityLabel = "Record"
        recBtn.addTarget(self, action: #selector(recTap), for: .touchUpInside)
        recDot.backgroundColor = UIColor(red: 1, green: 0.27, blue: 0.23, alpha: 1)
        recDot.layer.cornerRadius = 29
        recDot.isUserInteractionEnabled = false
        recBtn.addSubview(recDot)

        for v in [closeBtn, lensBtn, infoLbl, timeLbl, hintLbl, recBtn] as [UIView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(v)
        }
        recDot.translatesAutoresizingMaskIntoConstraints = false
        let g = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            closeBtn.topAnchor.constraint(equalTo: g.topAnchor, constant: 12),
            closeBtn.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 18),
            infoLbl.centerYAnchor.constraint(equalTo: closeBtn.centerYAnchor),
            infoLbl.centerXAnchor.constraint(equalTo: g.centerXAnchor),
            infoLbl.heightAnchor.constraint(equalToConstant: 30),
            infoLbl.widthAnchor.constraint(greaterThanOrEqualToConstant: 150),
            lensBtn.centerYAnchor.constraint(equalTo: closeBtn.centerYAnchor),
            lensBtn.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -18),
            recBtn.widthAnchor.constraint(equalToConstant: 76),
            recBtn.heightAnchor.constraint(equalToConstant: 76),
            recBtn.centerXAnchor.constraint(equalTo: g.centerXAnchor),
            recBtn.bottomAnchor.constraint(equalTo: g.bottomAnchor, constant: -18),
            recDot.centerXAnchor.constraint(equalTo: recBtn.centerXAnchor),
            recDot.centerYAnchor.constraint(equalTo: recBtn.centerYAnchor),
            recDot.widthAnchor.constraint(equalToConstant: 58),
            recDot.heightAnchor.constraint(equalToConstant: 58),
            timeLbl.bottomAnchor.constraint(equalTo: recBtn.topAnchor, constant: -10),
            timeLbl.centerXAnchor.constraint(equalTo: g.centerXAnchor),
            hintLbl.bottomAnchor.constraint(equalTo: recBtn.topAnchor, constant: -12),
            hintLbl.leadingAnchor.constraint(equalTo: g.leadingAnchor, constant: 24),
            hintLbl.trailingAnchor.constraint(equalTo: g.trailingAnchor, constant: -24)
        ])
        updateLensTitle()

        if motion.isDeviceMotionAvailable {
            motion.deviceMotionUpdateInterval = 0.1
            motion.startDeviceMotionUpdates(to: .main) { [weak self] m, _ in
                if let m = m { self?.gravity = m.gravity }
            }
        }
        configure()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview.frame = view.bounds
        applyOrientation()
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: { _ in self.applyOrientation() })
    }

    private var screenOrientation: UIInterfaceOrientation {
        view.window?.windowScene?.interfaceOrientation ?? .landscapeRight
    }

    private func videoOrientation() -> AVCaptureVideoOrientation {
        switch screenOrientation {
        case .portrait: return .portrait
        case .portraitUpsideDown: return .portraitUpsideDown
        case .landscapeLeft: return .landscapeLeft
        default: return .landscapeRight
        }
    }

    private func applyOrientation() {
        let o = videoOrientation()
        if let c = preview.connection, c.isVideoOrientationSupported { c.videoOrientation = o }
        // the file keeps the orientation it started in
        if !output.isRecording, let c = output.connection(with: .video), c.isVideoOrientationSupported { c.videoOrientation = o }
    }

    // MARK: camera

    private func configure() {
        let want = wantFps, lensName = lens
        queue.async {
            self.session.beginConfiguration()
            self.session.sessionPreset = .inputPriority
            for i in self.session.inputs { self.session.removeInput(i) }
            guard let d = GCLRecorderViewController.device(for: lensName) ?? GCLRecorderViewController.device(for: "wide"),
                  let input = try? AVCaptureDeviceInput(device: d), self.session.canAddInput(input) else {
                self.session.commitConfiguration()
                self.finish(.failure(GCLError(msg: "No back camera found")))
                return
            }
            self.session.addInput(input)
            if !self.session.outputs.contains(self.output), self.session.canAddOutput(self.output) {
                self.session.addOutput(self.output)
            }
            self.device = d
            if let pick = GCLRecorderViewController.bestFormat(d, fps: want) {
                do {
                    try d.lockForConfiguration()
                    d.activeFormat = pick.format
                    let range = pick.format.videoSupportedFrameRateRanges.max { $0.maxFrameRate < $1.maxFrameRate }
                    let dur: CMTime
                    if let r = range, pick.fps >= r.maxFrameRate - 0.5 { dur = r.minFrameDuration }
                    else { dur = CMTimeMake(value: 1, timescale: Int32(pick.fps.rounded())) }
                    d.activeVideoMinFrameDuration = dur
                    d.activeVideoMaxFrameDuration = dur
                    if d.isSmoothAutoFocusSupported { d.isSmoothAutoFocusEnabled = false }
                    d.unlockForConfiguration()
                    self.gotFps = 1.0 / CMTimeGetSeconds(dur)
                    self.dims = CMVideoFormatDescriptionGetDimensions(pick.format.formatDescription)
                } catch {
                    self.gotFps = 30
                }
            }
            if let c = self.output.connection(with: .video) {
                // stabilisation shifts and crops frames, which moves the gates. Keep it off.
                if c.isVideoStabilizationSupported { c.preferredVideoStabilizationMode = .off }
                if self.output.availableVideoCodecTypes.contains(.h264) {
                    self.output.setOutputSettings([AVVideoCodecKey: AVVideoCodecType.h264], for: c)
                }
            }
            self.session.commitConfiguration()
            if !self.session.isRunning { self.session.startRunning() }
            DispatchQueue.main.async {
                self.applyOrientation()
                let p = self.dims.height >= 1080 ? "1080p" : self.dims.height >= 720 ? "720p" : "\(self.dims.height)p"
                self.infoLbl.text = "  \(Int(self.gotFps.rounded())) fps · \(p)  "
            }
        }
    }

    private func updateLensTitle() {
        lensBtn.setTitle(lens == "ultra" ? "0.5×" : "1×", for: .normal)
    }

    @objc private func lensTap() {
        if output.isRecording { return }
        lens = lens == "ultra" ? "wide" : "ultra"
        updateLensTitle()
        configure()
    }

    @objc private func cancelTap() {
        if output.isRecording {
            done = true
            output.stopRecording()
        }
        finish(.failure(GCLError(msg: "cancelled")))
    }

    @objc private func recTap() {
        if output.isRecording { stop(); return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("gcl-\(UUID().uuidString).mov")
        // hold focus still while recording so it doesn't hunt as the athlete passes
        if let d = device, (try? d.lockForConfiguration()) != nil {
            if d.isFocusPointOfInterestSupported { d.focusPointOfInterest = CGPoint(x: 0.5, y: 0.5) }
            if d.isFocusModeSupported(.autoFocus) { d.focusMode = .autoFocus }
            else if d.isFocusModeSupported(.locked) { d.focusMode = .locked }
            d.unlockForConfiguration()
        }
        applyOrientation()
        queue.async { self.output.startRecording(to: url, recordingDelegate: self) }
        startedAt = Date()
        UIView.animate(withDuration: 0.2) {
            self.recDot.layer.cornerRadius = 8
            self.recDot.transform = CGAffineTransform(scaleX: 0.55, y: 0.55)
        }
        recBtn.accessibilityLabel = "Stop"
        hintLbl.isHidden = true
        lensBtn.isEnabled = false
        timeLbl.isHidden = false
        timeLbl.text = "0.0 s"
        UIApplication.shared.isIdleTimerDisabled = true
        timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            guard let self = self, let t0 = self.startedAt else { return }
            let t = Date().timeIntervalSince(t0)
            self.timeLbl.text = String(format: "%.1f s", t)
            if t >= self.maxSec { self.stop() }
        }
    }

    private func stop() {
        timer?.invalidate()
        timer = nil
        if output.isRecording { queue.async { self.output.stopRecording() } }
    }

    func fileOutput(_ output: AVCaptureFileOutput, didFinishRecordingTo url: URL, from connections: [AVCaptureConnection], error: Error?) {
        if done { try? FileManager.default.removeItem(at: url); return }
        var ok = error == nil
        if let e = error as NSError?, let fin = e.userInfo[AVErrorRecordingSuccessfullyFinishedKey] as? Bool, fin { ok = true }
        guard ok else { finish(.failure(error ?? GCLError(msg: "Recording failed"))); return }
        let portrait = videoOrientationOnMain().isPortrait
        var out: [String: Any] = [
            "url": url,
            "fps": gotFps,
            "width": Int(portrait ? dims.height : dims.width),
            "height": Int(portrait ? dims.width : dims.height),
            "fov": Double(device?.activeFormat.videoFieldOfView ?? 0),
            "lens": lens
        ]
        if let g = gravity {
            out["gravity"] = ["x": g.x, "y": g.y, "z": g.z]
            out["pitch"] = atan2(-g.z, sqrt(g.x * g.x + g.y * g.y)) * 180 / .pi
            out["roll"] = atan2(g.x, -g.y) * 180 / .pi
        }
        finish(.success(out))
    }

    private func videoOrientationOnMain() -> AVCaptureVideoOrientation {
        if Thread.isMainThread { return videoOrientation() }
        var o = AVCaptureVideoOrientation.landscapeRight
        DispatchQueue.main.sync { o = self.videoOrientation() }
        return o
    }

    private func finish(_ r: Result<[String: Any], Error>) {
        DispatchQueue.main.async {
            guard let cb = self.onDone else { return }
            self.onDone = nil
            self.timer?.invalidate()
            self.motion.stopDeviceMotionUpdates()
            UIApplication.shared.isIdleTimerDisabled = false
            self.queue.async { if self.session.isRunning { self.session.stopRunning() } }
            self.dismiss(animated: true) { cb(r) }
        }
    }
}

private extension AVCaptureVideoOrientation {
    var isPortrait: Bool { self == .portrait || self == .portraitUpsideDown }
}
