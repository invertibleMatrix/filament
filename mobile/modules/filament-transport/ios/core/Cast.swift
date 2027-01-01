import CoreMedia
import Foundation

/// One frame of a chat's browser as its machine casts it: the page whole, as a JPEG, or the next piece of its video
/// (H.264, its pieces apart as Annex B has them). `width` and `height`: the page's own size. `key`: it stands by itself.
struct CastFrame {
  let tab: String
  let seq: Int
  let width: Double
  let height: Double
  let film: Bool
  let key: Bool
  let data: Data

  init?(_ text: String) {
    guard let said = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any], let frame = said["frame"] as? [String: Any],
      let tab = frame["tab"] as? String, let words = frame["data"] as? String, let data = Data(base64Encoded: words)
    else { return nil }
    self.tab = tab
    self.data = data
    seq = (frame["seq"] as? NSNumber)?.intValue ?? 0
    width = (frame["width"] as? NSNumber)?.doubleValue ?? 0
    height = (frame["height"] as? NSNumber)?.doubleValue ?? 0
    film = frame["way"] as? String == "video"
    key = !film || frame["key"] as? Bool == true
  }
}

/// Where the frames that come on the phone's lines go: to what shows that cast, and never through the app's JavaScript.
/// Which cast one is of is the key it was asked for by.
final class Casts {
  static let shared = Casts()
  /// The most that is kept of a cast nothing shows yet.
  private static let most = 60
  private let lock = NSLock()
  private var shows: [String: (CastFrame) -> Void] = [:]
  /// What came before its view did, from the last frame that stands by itself: a page at rest sends no other.
  private var early: [String: [CastFrame]] = [:]
  private var over: [String] = []

  /// The key of a message that is a frame: as run-socket.js writes one, and nothing else.
  static func key(of text: String) -> String? {
    let head = text.prefix(120)
    guard head.hasPrefix(#"{"key":""#), let end = head.range(of: #"","frame":{"#) else { return nil }
    let key = head[head.index(head.startIndex, offsetBy: 8)..<end.lowerBound]
    return key.isEmpty || key.contains("\"") ? nil : String(key)
  }

  /// `to` is given each frame of that cast, in their order. It is called with the door shut: it hands them on and holds nothing.
  func show(_ key: String, _ to: @escaping (CastFrame) -> Void) {
    lock.lock()
    defer { lock.unlock() }
    shows[key] = to
    early.removeValue(forKey: key)?.forEach(to)
  }

  func leave(_ key: String) {
    lock.lock()
    defer { lock.unlock() }
    shows[key] = nil
    early[key] = nil
    over = over.suffix(15) + [key]
  }

  /// Whether the message was a frame, and is dealt with.
  func take(_ text: String) -> Bool {
    guard let key = Self.key(of: text) else { return false }
    guard let frame = CastFrame(text) else { return true }
    lock.lock()
    defer { lock.unlock() }
    if let to = shows[key] { to(frame) } else if !over.contains(key) {
      let kept = frame.key ? [] : early[key] ?? []
      if frame.key || !kept.isEmpty && kept.count < Self.most { early = [key: kept + [frame]] }
    }
    return true
  }
}

/// A video as the phone's decoder takes it: what its pieces are made by, and each with its length before it.
struct Film {
  private(set) var format: CMVideoFormatDescription?

  /// The units of a piece, without what parts them.
  static func units(_ data: Data) -> [Data] {
    let bytes = [UInt8](data)
    var units: [Data] = []
    var from: Int?
    var at = 0
    func end(_ to: Int) {
      guard let from else { return }
      // A zero before a start belongs to it: no unit ends with one.
      var to = to
      while to > from, bytes[to - 1] == 0 { to -= 1 }
      if to > from { units.append(Data(bytes[from..<to])) }
    }
    while at + 2 < bytes.count {
      if bytes[at + 2] > 1 { at += 3 } else if bytes[at] == 0, bytes[at + 1] == 0, bytes[at + 2] == 1 {
        end(at)
        at += 3
        from = at
      } else { at += 1 }
    }
    end(bytes.count)
    return units
  }

  /// The piece as it is shown at once; nil where it has no picture, or nothing it builds on came.
  mutating func sample(_ frame: CastFrame) -> CMSampleBuffer? {
    let units = Self.units(frame.data)
    let kind = { (unit: Data) in unit[unit.startIndex] & 31 }
    if let sps = units.first(where: { kind($0) == 7 }), let pps = units.first(where: { kind($0) == 8 }) { format = Self.format([UInt8](sps), [UInt8](pps)) ?? format }
    guard let format else { return nil }
    var body = Data()
    for unit in units where (1...5).contains(kind(unit)) {
      withUnsafeBytes(of: UInt32(unit.count).bigEndian) { body.append(contentsOf: $0) }
      body.append(unit)
    }
    guard !body.isEmpty else { return nil }
    var block: CMBlockBuffer?
    guard CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: body.count, blockAllocator: nil, customBlockSource: nil, offsetToData: 0, dataLength: body.count, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block) == noErr,
      let block, body.withUnsafeBytes({ CMBlockBufferReplaceDataBytes(with: $0.baseAddress!, blockBuffer: block, offsetIntoDestination: 0, dataLength: body.count) }) == noErr
    else { return nil }
    var sample: CMSampleBuffer?
    var size = body.count
    guard CMSampleBufferCreateReady(allocator: nil, dataBuffer: block, formatDescription: format, sampleCount: 1, sampleTimingEntryCount: 0, sampleTimingArray: nil, sampleSizeEntryCount: 1, sampleSizeArray: &size, sampleBufferOut: &sample) == noErr, let sample else { return nil }
    if let told = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true) as? [NSMutableDictionary], let first = told.first {
      first[kCMSampleAttachmentKey_DisplayImmediately] = true
      first[kCMSampleAttachmentKey_NotSync] = !frame.key
    }
    return sample
  }

  private static func format(_ sps: [UInt8], _ pps: [UInt8]) -> CMVideoFormatDescription? {
    var format: CMVideoFormatDescription?
    sps.withUnsafeBufferPointer { sps in
      pps.withUnsafeBufferPointer { pps in
        _ = CMVideoFormatDescriptionCreateFromH264ParameterSets(allocator: nil, parameterSetCount: 2, parameterSetPointers: [sps.baseAddress!, pps.baseAddress!], parameterSetSizes: [sps.count, pps.count], nalUnitHeaderLength: 4, formatDescriptionOut: &format)
      }
    }
    return format
  }
}
