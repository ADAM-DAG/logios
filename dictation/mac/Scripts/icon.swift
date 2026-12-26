import AppKit

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
// Only the combined app supplies the transparent Logios mark. Keep the
// standalone recorder's waveform independent of dashboard branding.
let mark: NSImage?
if CommandLine.arguments.count == 4 {
  guard let image = NSImage(contentsOfFile: CommandLine.arguments[2]) else {
    fatalError("Missing Logios mark")
  }
  mark = image
} else {
  precondition(CommandLine.arguments.count == 2)
  mark = nil
}
for size in [16, 32, 128, 256, 512] {
  for scale in [1, 2] {
    let n = CGFloat(size * scale)
    let pixels = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: Int(n), pixelsHigh: Int(n), bitsPerSample: 8,
      samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
      bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: pixels)
    let bounds = NSRect(x: n * 0.075, y: n * 0.075, width: n * 0.85, height: n * 0.85)
    let tile = NSBezierPath(roundedRect: bounds, xRadius: n * 0.19, yRadius: n * 0.19)
    NSColor(white: mark == nil ? 0.065 : 0, alpha: 1).setFill()
    tile.fill()
    if let mark {
      NSGraphicsContext.current?.imageInterpolation = .high
      mark.draw(in: bounds)
    } else {
      for (i, h) in [0.12, 0.28, 0.47, 0.22, 0.36, 0.17, 0.09].enumerated() {
        let w = 0.052 * n
        let x = (0.5 + CGFloat(i - 3) * 0.086) * n
        (i == 6 ? NSColor.systemRed : NSColor.white).setFill()
        NSBezierPath(
          roundedRect: NSRect(x: x - w / 2, y: (1 - h) * n / 2, width: w, height: h * n),
          xRadius: w / 2, yRadius: w / 2
        ).fill()
      }
    }
    let name = "icon_\(size)x\(size)" + (scale == 2 ? "@2x" : "") + ".png"
    try pixels.representation(using: .png, properties: [:])!.write(
      to: folder.appendingPathComponent(name))
  }
}

if let mark {
  // The shared icon has a centered 56% glyph. Remove the app tile's padding
  // for the monochrome menu bar template, leaving one point at each edge.
  let resources = URL(fileURLWithPath: CommandLine.arguments[3])
  for scale in [1, 2] {
    let n = 18 * scale
    let image = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: n, pixelsHigh: n, bitsPerSample: 8,
      samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
      bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: image)
    NSGraphicsContext.current?.imageInterpolation = .high
    let size = CGFloat(16 * scale) / 0.56
    let origin = (CGFloat(n) - size) / 2
    mark.draw(in: NSRect(x: origin, y: origin, width: size, height: size))
    let name = scale == 1 ? "LogiosMarkTemplate.png" : "LogiosMarkTemplate@2x.png"
    try image.representation(using: .png, properties: [:])!.write(
      to: resources.appendingPathComponent(name))
  }
}
