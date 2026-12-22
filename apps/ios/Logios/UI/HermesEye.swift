import SwiftUI

/// Hermes, alive: the Logios disc set in fine rounded cells, its bite turned
/// into an eye. Every edge (the disc, the socket, the lids, the pupil) is drawn
/// by cell size, so the eye glides across the grid instead of stepping.
///
/// Motion is quiet on purpose: eased glances with no overshoot and unhurried
/// blinks. The cells are particles on springs: a finger parts them and they
/// flow back; a touch sends a ring out through them.
struct HermesEye: View {
    enum Mood: Hashable {
        /// Looks around now and then, blinks.
        case idle
        /// Working: looks up and away, pupil narrowed, slow drift.
        case thinking
        /// You're typing: looks down and reads along.
        case listening
        /// Offline: lids almost shut.
        case asleep
    }

    /// A point to glance at, in global coordinates. A new `id` is a new glance.
    struct Glance: Equatable {
        var point: CGPoint
        var id: Int
    }

    var size: CGFloat = 120
    var mood: Mood = .idle
    var color: Color = .white
    /// Touch sends a ring through the cells; a drag parts them.
    var interactive = true
    /// Off for still copies (a list of replies).
    var animated = true
    var glance: Glance?
    /// Characters typed so far. While listening, the eye reads along.
    var reading = 0
    /// Bump to make it blink once (a reply landed).
    var nod = 0

    @State private var brain = EyeBrain()
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var live: Bool { animated && !reduceMotion }

    var body: some View {
        TimelineView(.animation(paused: !live)) { ctx in
            Canvas { gc, canvas in
                let t = ctx.date.timeIntervalSinceReferenceDate
                let pose: EyePose
                let n = Self.cells(for: size)
                if live {
                    brain.step(to: t, mood: mood, reading: reading, cells: interactive ? n : 0)
                    pose = brain.pose
                } else {
                    pose = .rest(mood)
                }
                EyeRenderer.draw(in: &gc, canvas: canvas, side: size, pose: pose, cells: n, swarm: interactive ? brain.offsets : nil, color: color)
            }
            // Room around the mark for cells pushed past its edge.
            .frame(width: size * 1.3, height: size * 1.3)
        }
        .frame(width: size, height: size)
        .contentShape(Circle())
        .gesture(interactive && live ? touch : nil)
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { brain.frame = $0 }
        .onChange(of: glance) { _, g in if let g, live { brain.glance(at: g.point) } }
        .onChange(of: nod) { _, _ in if live { brain.blink() } }
        .accessibilityHidden(true)
    }

    /// Denser for bigger marks; never so fine the eye stops reading.
    static func cells(for size: CGFloat) -> Int {
        // Line-height marks get the coarse grid of the simple mark, so the eye reads.
        if size <= 20 { return 9 }
        let n = Int((size / 4.2).rounded())
        return min(31, max(11, n)) | 1
    }

    private var touch: some Gesture {
        DragGesture(minimumDistance: 0)
            .onChanged { v in
                let r = size / 2
                let p = SIMD2((v.location.x - r) / r, (v.location.y - r) / r)
                if !brain.touching {
                    Haptics.press()
                    brain.touchDown(at: p)
                }
                brain.touchMoved(to: p)
            }
            .onEnded { v in
                brain.touchUp(tapped: hypot(v.translation.width, v.translation.height) < 10)
            }
    }
}

// MARK: - Pose

/// Everything the renderer needs for one frame.
struct EyePose {
    /// Where the pupil sits in the socket, each axis -1...1.
    var look = CGPoint.zero
    /// 0 open, 1 shut.
    var lid: Double = 0
    /// Pupil radius as a share of the socket.
    var pupil: Double = 0.5

    static func rest(_ mood: HermesEye.Mood) -> EyePose {
        var p = EyePose()
        switch mood {
        case .asleep: p.lid = 1; p.look = CGPoint(x: 0, y: 0.4)
        case .thinking: p.look = CGPoint(x: -0.5, y: -0.5); p.pupil = 0.46
        case .listening: p.look = CGPoint(x: -0.3, y: 0.8)
        case .idle: break
        }
        return p
    }
}

/// A critically damped spring: gets there smoothly, never overshoots.
private struct Ease {
    var value: Double
    var velocity = 0.0
    init(_ v: Double) { value = v }

    mutating func step(to target: Double, omega w: Double, dt: Double) {
        let a = w * w * (target - value) - 2 * w * velocity
        velocity += a * dt
        value += velocity * dt
    }
}

/// Springs and timers behind the eye. A reference type so the canvas can step
/// it every frame without invalidating the view.
@MainActor
final class EyeBrain {
    var frame: CGRect = .zero
    private(set) var touching = false

    private var lookX = Ease(0), lookY = Ease(0)
    private var pupil = Ease(0.5)
    private var lidRest = Ease(0)

    // The swarm: each cell's offset from home and its velocity, in disc units.
    private var n = 0
    private(set) var offsets: [SIMD2<Double>] = []
    private var velocities: [SIMD2<Double>] = []
    private var finger: SIMD2<Double>?
    private var fingerLast: SIMD2<Double>?
    private var fingerVelocity = SIMD2<Double>(0, 0)
    private var rings: [(origin: SIMD2<Double>, start: Double)] = []
    private var settled = true

    private var target = CGPoint.zero
    private var steerTarget: CGPoint?
    private var glanceTarget: (point: CGPoint, until: Double)?
    private var blinkAt = -10.0
    private var last: Double?
    private var nextLook = 0.0
    private var nextBlink = 0.0
    private var lastReading = 0

    private(set) var pose = EyePose()

    func touchDown(at p: SIMD2<Double>) {
        touching = true
        finger = p
        fingerLast = p
        fingerVelocity = .zero
        rings.append((p, now))
        settled = false
    }

    func touchMoved(to p: SIMD2<Double>) {
        finger = p
        // The eye follows the finger, measured from the eye itself.
        let x = p.x - EyeRenderer.socket.x, y = p.y - EyeRenderer.socket.y
        let d = max(0.001, hypot(x, y))
        let reach = min(1, d / 0.6)
        steerTarget = CGPoint(x: x / d * reach, y: y / d * reach)
    }

    func touchUp(tapped: Bool) {
        touching = false
        finger = nil
        fingerLast = nil
        steerTarget = nil
        if tapped { blink() }
        nextLook = now + 0.9
    }

    /// Look toward a point on screen for a moment.
    func glance(at point: CGPoint) {
        guard frame.width > 0 else { return }
        let c = CGPoint(x: frame.minX + frame.width * (0.5 + EyeRenderer.socket.x / 2),
                        y: frame.minY + frame.height * (0.5 + EyeRenderer.socket.y / 2))
        let x = point.x - c.x, y = point.y - c.y
        let d = max(1, hypot(x, y))
        let reach = min(1, d / 140)
        glanceTarget = (CGPoint(x: x / d * reach, y: y / d * reach), now + 1.4)
    }

    func blink() { blinkAt = now }

    private var now: Double { last ?? Date().timeIntervalSinceReferenceDate }

    func step(to t: Double, mood: HermesEye.Mood, reading: Int, cells: Int) {
        if last == nil {
            last = t
            nextLook = t + 1.2
            nextBlink = t + Double.random(in: 1.5...3.5)
        }
        let dt = min(1.0 / 30, max(0, t - (last ?? t)))
        last = t

        if let g = glanceTarget, t > g.until { glanceTarget = nil; nextLook = t + 0.8 }

        // Where to look, and how quickly to get there.
        var omega = 20.0
        if let s = steerTarget {
            target = s
            omega = 18
        } else if let g = glanceTarget {
            target = g.point
        } else {
            switch mood {
            case .idle:
                if t >= nextLook {
                    // Mostly near the middle; now and then a longer look away.
                    let far = Double.random(in: 0...1) < 0.3
                    let a = Double.random(in: 0...(2 * .pi))
                    let r = far ? Double.random(in: 0.55...0.85) : Double.random(in: 0...0.28)
                    target = CGPoint(x: cos(a) * r, y: sin(a) * r * 0.8)
                    nextLook = t + Double.random(in: 1.6...4.2)
                    if far && Double.random(in: 0...1) < 0.25 { blinkAt = t + 0.05 }
                }
            case .thinking:
                // Working: reads across in short hops, three lines, then back to the top.
                let period = 1.7
                let line = Int(t / period)
                let along = t / period - Double(line)
                let hop = min(3, Int(along * 4))
                let rows = [-0.5, -0.05, 0.4]
                target = CGPoint(x: -0.7 + 1.4 * Double(hop) / 3, y: rows[line % 3])
                omega = 24
            case .listening:
                // Reads along the line as you type, back to the start on each new line.
                let col = Double(reading % 34) / 34
                target = CGPoint(x: -0.6 + col * 1.2, y: 0.82)
                omega = reading != lastReading ? 26 : 12
            case .asleep:
                target = CGPoint(x: 0, y: 0.4)
                omega = 3
            }
        }
        lastReading = reading
        lookX.step(to: target.x, omega: omega, dt: dt)
        lookY.step(to: target.y, omega: omega, dt: dt)

        // Blinks: quick close, slower open, every few seconds.
        if mood != .asleep, steerTarget == nil, t >= nextBlink {
            blinkAt = t
            nextBlink = t + Double.random(in: 3...6.5)
        }
        lidRest.step(to: mood == .asleep ? 1 : 0, omega: 4, dt: dt)
        let lid = max(lidRest.value, blinkCurve(t - blinkAt))

        let wantPupil: Double = switch mood {
        case .thinking: 0.46
        case .listening: 0.52
        default: touching ? 0.56 : 0.5
        }
        pupil.step(to: wantPupil, omega: 8, dt: dt)

        stepSwarm(t: t, dt: dt, cells: cells)
        pose = EyePose(look: CGPoint(x: lookX.value, y: lookY.value), lid: lid, pupil: pupil.value)
    }

    /// Cells on springs. A finger pushes the ones near it aside (and a little
    /// along with its motion); rings kick each cell outward as they pass.
    private func stepSwarm(t: Double, dt: Double, cells: Int) {
        if cells != n {
            n = cells
            offsets = Array(repeating: .zero, count: n * n)
            velocities = offsets
            settled = true
        }
        guard n > 0, !settled || finger != nil || !rings.isEmpty, dt > 0 else { return }

        if let f = finger {
            let v = (f - (fingerLast ?? f)) / dt
            fingerVelocity += (v - fingerVelocity) * min(1, dt * 14)
            fingerLast = f
        } else {
            fingerVelocity *= 0.8
        }
        rings.removeAll { (t - $0.start) * Self.ringSpeed > 2.8 }

        let k = 190.0                      // pull home
        let c = 2 * sqrt(k) * 0.34         // light damping: they overshoot home once, softly
        let reach = 0.3, push = 0.15       // how wide and how far a finger parts them
        var energy = 0.0
        for row in 0..<n {
            for col in 0..<n {
                let i = row * n + col
                let home = SIMD2(((Double(col) + 0.5) / Double(n)) * 2 - 1, ((Double(row) + 0.5) / Double(n)) * 2 - 1)
                guard home.x * home.x + home.y * home.y < 1.1 else { continue }

                var target = SIMD2<Double>(0, 0)
                if let f = finger {
                    let d = home - f
                    let dist = max(0.0001, (d * d).sum().squareRoot())
                    let fall = exp(-(dist * dist) / (reach * reach))
                    target = d / dist * push * fall + fingerVelocity * 0.035 * fall
                }
                for ring in rings {
                    let d = home - ring.origin
                    let dist = max(0.0001, (d * d).sum().squareRoot())
                    let r0 = (t - dt - ring.start) * Self.ringSpeed, r1 = (t - ring.start) * Self.ringSpeed
                    if dist > r0 && dist <= r1 {
                        velocities[i] += d / dist * 1.5 * exp(-dist * 1.1)
                    }
                }
                velocities[i] += (k * (target - offsets[i]) - c * velocities[i]) * dt
                offsets[i] += velocities[i] * dt
                energy = max(energy, abs(offsets[i].x) + abs(offsets[i].y) + abs(velocities[i].x) * 0.05 + abs(velocities[i].y) * 0.05)
            }
        }
        settled = finger == nil && rings.isEmpty && energy < 0.0008
        if settled {
            for i in offsets.indices { offsets[i] = .zero; velocities[i] = .zero }
        }
    }

    private static let ringSpeed = 2.6   // disc radii per second

    /// 0 → 1 → 0 in about 0.22 s, eased at both ends.
    private func blinkCurve(_ s: Double) -> Double {
        let close = 0.08, hold = 0.02, open = 0.13
        guard s >= 0, s < close + hold + open else { return 0 }
        if s < close { let x = s / close; return x * x }
        if s < close + hold { return 1 }
        let x = (s - close - hold) / open
        return 1 - x * x * (3 - 2 * x)
    }
}

// MARK: - Drawing

enum EyeRenderer {
    /// Where the eye sits on the disc (disc radius = 1): the bite in the mark.
    static let socket = (x: 0.36, y: -0.34, r: 0.34)
    private static let light: (Double, Double, Double) = {
        let l = (-0.55, -0.62, 0.56)
        let n = sqrt(l.0 * l.0 + l.1 * l.1 + l.2 * l.2)
        return (l.0 / n, l.1 / n, l.2 / n)
    }()

    static func draw(in gc: inout GraphicsContext, canvas: CGSize, side: CGFloat, pose p: EyePose, cells n: Int, swarm: [SIMD2<Double>]?, color: Color) {
        if n <= 9 { return drawPixel(in: &gc, canvas: canvas, side: side, pose: p, color: color) }
        // Whole-pixel pitch, so the gaps are even.
        let ds = gc.environment.displayScale
        let cell = (side / Double(n) * ds).rounded() / ds
        let radius = cell * Double(n) / 2
        let swarm = swarm?.count == n * n ? swarm : nil
        let ox = (canvas.width / 2 * ds).rounded() / ds, oy = (canvas.height / 2 * ds).rounded() / ds
        let w = 2 / Double(n)   // one cell in disc units

        // Small marks get a larger eye so it still reads at title size.
        let small = n <= 15
        let sock = small ? (x: 0.3, y: -0.28, r: 0.43) : socket
        let pupilR = sock.r * p.pupil * (small ? 1.1 : 1)
        let travel = sock.r - pupilR - w * 0.4
        let pc = (x: sock.x + p.look.x * travel, y: sock.y + p.look.y * travel)
        let base = 0.8
        let lineRow = Int((((sock.y + 0.14 * sock.r) + 1) / w - 0.5).rounded())

        var path = Path()
        for row in 0..<n {
            for col in 0..<n {
                let u = ((Double(col) + 0.5) / Double(n)) * 2 - 1
                let v = ((Double(row) + 0.5) / Double(n)) * 2 - 1
                let r = sqrt(u * u + v * v)
                let disc = cover(1 - r, w)
                guard disc > 0 else { continue }

                // The open part of the eye: inside the socket and between the lids.
                let su = (u - sock.x) / sock.r, sv = (v - sock.y) / sock.r
                var open = 0.0, line = 0.0
                if su * su + sv * sv < 1.4 {
                    let inSocket = cover((1 - sqrt(su * su + sv * sv)) * sock.r, w)
                    let top = -1.1 + 1.24 * p.lid + 0.2 * p.lid * su * su
                    let bottom = 1.1 - 0.96 * p.lid - 0.1 * p.lid * su * su
                    let between = cover((sv - top) * sock.r, w) * cover((bottom - sv) * sock.r, w)
                    open = inSocket * between
                    // A shut eye keeps a thin line where the lids meet.
                    let shut = min(1, max(0, (p.lid - 0.7) / 0.3))
                    // Snapped to one row of cells, so it reads as a clean line.
                    if shut > 0, row == lineRow, abs(su) < 0.85 {
                        line = shut * cover((0.85 - abs(su)) * sock.r, w)
                    }
                }
                let pupil = cover(pupilR - hypot(u - pc.x, v - pc.y), w)

                // Lit from the upper left, like the ASCII sphere. Small marks stay
                // flat, like the simple mark they sit next to.
                var skin = 1.0
                if !small {
                    let z = sqrt(max(0, 1 - min(1, r * r)))
                    let lit = max(0, u * light.0 + v * light.1 + z * light.2)
                    skin = 0.5 + 0.5 * pow(lit, 1.1)
                }
                var fill = disc * ((1 - open) * skin + open * pupil) * (1 - line)
                guard fill > 0.22 else { continue }

                var x = ox + (Double(col) + 0.5 - Double(n) / 2) * cell
                var y = oy + (Double(row) + 0.5 - Double(n) / 2) * cell
                if let o = swarm?[row * n + col], o.x != 0 || o.y != 0 {
                    x += o.x * radius
                    y += o.y * radius
                    // Cells thin out as they're pushed, like particles parting.
                    let moved = (o.x * o.x + o.y * o.y).squareRoot()
                    fill *= 1 - min(0.45, moved * 2.6)
                }
                let s = cell * (small ? 0.84 : base) * fill
                path.addRoundedRect(
                    in: CGRect(x: x - s / 2, y: y - s / 2, width: s, height: s),
                    cornerSize: CGSize(width: s * (small ? 0.22 : 0.26), height: s * (small ? 0.22 : 0.26)),
                    style: .continuous
                )
            }
        }
        gc.fill(path, with: .color(color))
    }

    /// Line-height eye: the simple mark's grid at 9×9, its bite a 3×3 eye with a
    /// one-cell pupil that hops between the nine spots. Every cell on or off.
    private static func drawPixel(in gc: inout GraphicsContext, canvas: CGSize, side: CGFloat, pose p: EyePose, color: Color) {
        let n = 9
        let ds = gc.environment.displayScale
        let pitch = (side / Double(n) * ds).rounded() / ds
        let gap = pitch * 0.16
        let s = pitch - gap
        let ox = ((canvas.width - pitch * Double(n)) / 2 * ds).rounded() / ds
        let oy = ((canvas.height - pitch * Double(n)) / 2 * ds).rounded() / ds

        let eye = (col: 5, row: 2)
        let px = eye.col + Int((p.look.x * 1.2).rounded()).clamped(-1, 1)
        let py = eye.row + Int((p.look.y * 1.2).rounded()).clamped(-1, 1)
        // Blink: the top row of the eye closes first, then the bottom, leaving a line.
        let topShut = p.lid > 0.35, bottomShut = p.lid > 0.7

        var path = Path()
        for row in 0..<n {
            for col in 0..<n {
                let u = ((Double(col) + 0.5) / Double(n)) * 2 - 1
                let v = ((Double(row) + 0.5) / Double(n)) * 2 - 1
                guard u * u + v * v < 1 else { continue }
                let dc = col - eye.col, dr = row - eye.row
                if abs(dc) <= 1 && abs(dr) <= 1 {
                    let lidded = (dr == -1 && topShut) || (dr == 1 && bottomShut)
                    let pupil = col == px && row == py && !bottomShut
                    guard lidded || pupil else { continue }
                }
                let rect = CGRect(x: ox + Double(col) * pitch + gap / 2, y: oy + Double(row) * pitch + gap / 2, width: s, height: s)
                path.addRoundedRect(in: rect, cornerSize: CGSize(width: s * 0.22, height: s * 0.22), style: .continuous)
            }
        }
        gc.fill(path, with: .color(color))
    }

    /// How much of a cell lies inside an edge, from the signed distance to it.
    private static func cover(_ distance: Double, _ cell: Double) -> Double {
        min(1, max(0, distance / cell + 0.5))
    }
}

#if DEBUG
/// Debug only (logios://eye): every mood at every size the app uses.
/// Tap anywhere and it glances there.
struct EyeGallery: View {
    @State private var mood: HermesEye.Mood = .idle
    @State private var glance: HermesEye.Glance?
    @State private var text = ""
    private let moods: [(String, HermesEye.Mood)] = [("Idle", .idle), ("Thinking", .thinking), ("Listening", .listening), ("Asleep", .asleep)]

    var body: some View {
        VStack(spacing: 32) {
            Spacer()
            HermesEye(size: 150, mood: mood, glance: glance, reading: text.count)
            HStack(spacing: 22) {
                HermesEye(size: 15, mood: mood, interactive: false)
                HermesEye(size: 20, mood: mood, interactive: false)
                HermesEye(size: 24, mood: mood, interactive: false)
                HermesEye(size: 44, mood: mood, interactive: false, glance: glance)
            }
            // The streaming reply card, as in the chat.
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 7) {
                    LogiosMark(size: 13)
                    Text("Hermes").font(.footnote.weight(.semibold)).foregroundStyle(Palette.t2)
                    Text("Sonnet 5.5").font(.caption).foregroundStyle(Palette.t4)
                    Spacer()
                }
                HStack(spacing: 8) {
                    HermesEye(size: 17, mood: .thinking, interactive: false)
                        .padding(.leading, -2)
                    Text("Running a command")
                    Text("13s").monospacedDigit().foregroundStyle(Palette.t4)
                }
                .font(.footnote)
                .foregroundStyle(Palette.t3)
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
            .padding(.horizontal, 16)
            Spacer()
            VStack(spacing: 12) {
                Picker("Mood", selection: $mood) {
                    ForEach(moods, id: \.0) { Text($0.0).tag($0.1) }
                }
                TextField("Type to see it read along", text: $text)
                    .padding(12)
                    .background(Palette.card, in: Capsule())
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Palette.bg)
        .contentShape(Rectangle())
        .simultaneousGesture(SpatialTapGesture(coordinateSpace: .global).onEnded { v in
            glance = .init(point: v.location, id: (glance?.id ?? 0) + 1)
        })
    }
}
#endif

private extension Int {
    func clamped(_ lo: Int, _ hi: Int) -> Int { Swift.min(hi, Swift.max(lo, self)) }
}
