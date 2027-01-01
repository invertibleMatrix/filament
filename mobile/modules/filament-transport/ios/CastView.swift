import AVFoundation
import ExpoModulesCore
import UIKit

/// Makes a cast's frames ready, one after another. It knows nothing of the view: what holds a view off the main thread can
/// be the last to let go of it.
private final class Maker {
  enum Made { case picture(CGImage), film(CMSampleBuffer) }
  private let work = DispatchQueue(label: "filament.cast", qos: .userInteractive)
  private var film = Film()

  func make(_ frame: CastFrame, _ then: @escaping (Made) -> Void) {
    work.async { [self] in
      let made: Made?
      if frame.film { made = film.sample(frame).map(Made.film) } else {
        let image = UIImage(data: frame.data)
        made = (image?.preparingForDisplay() ?? image)?.cgImage.map(Made.picture)
      }
      if let made { DispatchQueue.main.async { then(made) } }
    }
  }
}

/// A chat's browser as its machine casts it, drawn edge to edge: what shows it has the page's shape. Of a video each piece
/// builds on the one before: where one is lost, or the phone decodes none, it says so and the cast is asked for anew.
final class CastView: ExpoView {
  private let onShown = EventDispatcher()
  private let onSeen = EventDispatcher()
  private let onLost = EventDispatcher()
  private let picture = CALayer()
  private let film = AVSampleBufferDisplayLayer()
  private let maker = Maker()
  private var key = ""
  private var shown: (tab: String, width: Double, height: Double)?
  /// The last piece that was drawn, and whether its number is about to be said.
  private var drew = 0
  private var telling = false
  /// It was said that the video is lost: what comes of it is left out up to a piece that stands by itself.
  private var lost = false
  /// The phone could not show the video, and none of it was shown since.
  private var failed = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    picture.contentsGravity = .resize
    film.videoGravity = .resize
    film.isHidden = true
    layer.addSublayer(picture)
    layer.addSublayer(film)
    // A page at rest sends nothing that would show the video is gone.
    NotificationCenter.default.addObserver(self, selector: #selector(back), name: UIApplication.willEnterForegroundNotification, object: nil)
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
    Casts.shared.show(next) { [weak self, maker] frame in
      maker.make(frame) { [weak self] made in
        guard let self, self.key == next else { return }
        switch made {
        case .picture(let image): self.draw(frame, image)
        case .film(let sample): self.draw(frame, sample)
        }
      }
    }
  }

  private func draw(_ frame: CastFrame, _ image: CGImage) {
    still { picture.contents = image; film.isHidden = true }
    tell(frame)
  }

  private func draw(_ frame: CastFrame, _ sample: CMSampleBuffer) {
    if film.status == .rendering { failed = false }
    if gone() { return }
    if lost, !frame.key { return }
    lost = false
    film.enqueue(sample)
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
  /// Whether the video's layer stands still: the phone takes its decoder away while the app is out of sight, and one that
  /// fails again once begun anew decodes no such video.
  private func gone() -> Bool {
    let fails = film.status == .failed
    guard fails || film.requiresFlushToResumeDecoding else { return false }
    film.flush()
    lost = true
    onLost(["why": fails && failed ? "broke" : "cut"])
    failed = failed || fails
    return true
  }
  @objc private func back() {
    if !film.isHidden { _ = gone() }
  }

  /// What is drawn now, as that is another page or another size.
  private func tell(_ frame: CastFrame) {
    guard shown?.tab != frame.tab || shown?.width != frame.width || shown?.height != frame.height else { return }
    shown = (frame.tab, frame.width, frame.height)
    onShown(["tab": frame.tab, "width": frame.width, "height": frame.height])
  }
}
