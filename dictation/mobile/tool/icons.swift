import AppKit

func icon(_ px: Int, _ file: String) throws {
  let n = CGFloat(px)
  let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 3,
    hasAlpha: false, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
  NSColor(white: 0.065, alpha: 1).setFill()
  NSBezierPath(rect: NSRect(x: 0, y: 0, width: n, height: n)).fill()
  for (i, h) in [0.12, 0.28, 0.47, 0.22, 0.36, 0.17, 0.09].enumerated() {
    let w = 0.052 * n
    let x = (0.5 + CGFloat(i - 3) * 0.086) * n
    (i == 6 ? NSColor.systemRed : NSColor.white).setFill()
    NSBezierPath(
      roundedRect: NSRect(x: x - w / 2, y: (1 - h) * n / 2, width: w, height: h * n),
      xRadius: w / 2, yRadius: w / 2
    ).fill()
  }
  try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: file))
}
for (scale, px) in ["mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192] {
  try icon(px, "android/app/src/main/res/mipmap-\(scale)/ic_launcher.png")
}
let path = "ios/Runner/Assets.xcassets/AppIcon.appiconset/"
let raw = try Data(contentsOf: URL(fileURLWithPath: path + "Contents.json"))
let info = try JSONSerialization.jsonObject(with: raw) as! [String: Any]
for entry in info["images"] as! [[String: String]] {
  let size = Double(entry["size"]!.split(separator: "x")[0])!
  let scale = Double(entry["scale"]!.dropLast())!
  try icon(Int(size * scale), path + entry["filename"]!)
}
