import AppKit

// The app and Applications icons are real draggable Finder items.
let root = URL(fileURLWithPath: CommandLine.arguments[1])
for scale in [1, 2] {
  let pixels = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: 600 * scale,
    pixelsHigh: 366 * scale, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
    isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: pixels)
  NSGraphicsContext.current?.cgContext.scaleBy(x: CGFloat(scale), y: CGFloat(scale))
  let bounds = NSRect(x: 0, y: 0, width: 600, height: 366)
  NSColor(white: 0.96, alpha: 1).setFill()
  bounds.fill()
  func line(
    _ value: String, _ y: CGFloat, _ size: CGFloat, _ weight: NSFont.Weight, _ gray: CGFloat
  ) {
    let str = NSAttributedString(
      string: value,
      attributes: [
        .font: NSFont.systemFont(ofSize: size, weight: weight),
        .foregroundColor: NSColor(white: gray, alpha: 1),
      ])
    str.draw(at: NSPoint(x: (600 - str.size().width) / 2, y: y))
  }
  line("Install Logios", 300, 26, .semibold, 0.06)
  line("Drag Logios to Applications.", 273, 15, .regular, 0.31)
  let arrow = NSBezierPath()
  arrow.move(to: NSPoint(x: 270, y: 194))
  arrow.line(to: NSPoint(x: 330, y: 194))
  arrow.move(to: NSPoint(x: 315, y: 209))
  arrow.line(to: NSPoint(x: 330, y: 194))
  arrow.line(to: NSPoint(x: 315, y: 179))
  arrow.lineCapStyle = .round
  arrow.lineJoinStyle = .round
  arrow.lineWidth = 3.5
  NSColor(white: 0.34, alpha: 1).setStroke()
  arrow.stroke()
  line("Eject this disk, then open Logios from Applications.", 45, 14, .medium, 0.18)
  line("Press ⌘, to set up dictation and shortcuts.", 23, 13, .regular, 0.35)
  let name = scale == 1 ? "Install.png" : "Install@2x.png"
  try pixels.representation(using: .png, properties: [:])!.write(
    to: root.appendingPathComponent(name))
}
