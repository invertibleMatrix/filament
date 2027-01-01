import AVFoundation
import ExpoModulesCore
import UIKit

/// A chat's browser as its machine casts it, drawn edge to edge: what shows it has the page's shape. Of a video each piece
/// builds on the one before: where one is lost, or the phone decodes none, it says so and the cast is asked for anew.
final class CastView: ExpoView {
  private let onShown = EventDispatcher()
  private let onSeen = EventDispatcher()
  private let onLost = EventDispatcher()
  private let picture = CALayer()
  private let film = AVSampleBufferDisplayLayer()
  /// Where frames are made ready, one after another.
  private let work = DispatchQueue(label: "filament.cast", qos: .userInteractive)
  private var made = Film()
  private var key = ""
  private var shown: (tab: String, width: Double, height: Double)?
  /// The last piece that was drawn, and whether its number is about to be said.
  private var drew = 0
  private var telling = false
  /// Pictures on their way: one that another has overtaken is not drawn.
  private var newest = 0
  /// It was said that the video is lost: what comes of it is left out up to a piece that stands by itself.
  private var lost = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    picture.contentsGravity = .resize
    film.videoGravity = .resize
    film.isHidden = true
    layer.addSublayer(picture)
    layer.addSublayer(film)
  }
  deinit { if !key.isEmpty { Casts.shared.leave(key) } }

  override func layoutSubviews() {
    super.layoutSubviews()
    still { picture.frame = bounds; film.frame = bounds }
  }
  /// With none of the slide a layer does by itself.
  private func still(_ change: () -> Void) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    change()
    CATransaction.commit()
  }

  func show(_ next: String) {
    guard next != key else { return }
    if !key.isEmpty { Casts.shared.leave(key) }
    key = next
    if next.isEmpty { return }
    Casts.shared.show(next) { [weak self] frame in self?.work.async { self?.ready(frame) } }
  }

  private func ready(_ frame: CastFrame) {
    if frame.film {
      guard let sample = made.sample(frame) else { return }
      return DispatchQueue.main.async { self.draw(frame, sample) }
    }
    guard let image = UIImage(data: frame.data), let drawn = (image.preparingForDisplay() ?? image).cgImage else { return }
    DispatchQueue.main.async { self.draw(frame, drawn) }
  }

  private func draw(_ frame: CastFrame, _ image: CGImage) {
    guard frame.tab != shown?.tab || frame.seq > newest else { return }
    newest = frame.seq
    still { picture.contents = image; film.isHidden = true }
    tell(frame)
  }

  private func draw(_ frame: CastFrame, _ sample: CMSampleBuffer) {
    if film.status == .failed {
      film.flush()
      return loses("broke")
    }
    // The phone took the decoder away while the app was out of sight.
    if film.requiresFlushToResumeDecoding {
      film.flush()
      if !frame.key { return loses("cut") }
    }
    if lost, !frame.key { return }
    lost = false
    film.enqueue(sample)
    newest = frame.seq
    still { film.isHidden = false }
    tell(frame)
    drew = frame.seq
    guard !telling else { return }
    telling = true
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.06) { [weak self] in
      guard let self else { return }
      self.telling = false
      self.onSeen(["seq": self.drew])
    }
  }
  private func loses(_ why: String) {
    guard !lost else { return }
    lost = true
    onLost(["why": why])
  }

  /// What is drawn now, as that is another page or another size.
  private func tell(_ frame: CastFrame) {
    guard shown?.tab != frame.tab || shown?.width != frame.width || shown?.height != frame.height else { return }
    shown = (frame.tab, frame.width, frame.height)
    onShown(["tab": frame.tab, "width": frame.width, "height": frame.height])
  }
}
