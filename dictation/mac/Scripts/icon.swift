import AppKit

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
for size in [16, 32, 128, 256, 512] {
  for scale in [1, 2] {
    let n = CGFloat(size * scale)
    let pixels = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: Int(n), pixelsHigh: Int(n), bitsPerSample: 8,
      samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
      bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: pixels)
    let tile = NSBezierPath(
      roundedRect: NSRect(x: n * 0.075, y: n * 0.075, width: n * 0.85, height: n * 0.85),
      xRadius: n * 0.19, yRadius: n * 0.19)
    NSColor(white: 0.065, alpha: 1).setFill()
    tile.fill()
    for (i, h) in [0.12, 0.28, 0.47, 0.22, 0.36, 0.17, 0.09].enumerated() {
      let w = 0.052 * n
      let x = (0.5 + CGFloat(i - 3) * 0.086) * n
      (i == 6 ? NSColor.systemRed : NSColor.white).setFill()
      NSBezierPath(
        roundedRect: NSRect(x: x - w / 2, y: (1 - h) * n / 2, width: w, height: h * n),
        xRadius: w / 2, yRadius: w / 2
      ).fill()
    }
    let name = "icon_\(size)x\(size)" + (scale == 2 ? "@2x" : "") + ".png"
    try pixels.representation(using: .png, properties: [:])!.write(
      to: folder.appendingPathComponent(name))
  }
}
