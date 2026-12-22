import Foundation

/// Text formats shared by every screen, ported from the web board's `format.ts`.
enum Fmt {
    private static let M: Double = 60_000
    private static let H: Double = 60 * M
    private static let D: Double = 24 * H

    private static let gb = Locale(identifier: "en_GB")

    private static func formatter(_ template: String) -> DateFormatter {
        let f = DateFormatter()
        f.locale = gb
        f.setLocalizedDateFormatFromTemplate(template)
        return f
    }
    private static let clockF: DateFormatter = {
        let f = DateFormatter()
        f.locale = gb
        f.dateFormat = "HH:mm"
        return f
    }()
    private static let weekdayF = formatter("EEE")
    private static let dayMonthF: DateFormatter = {
        let f = DateFormatter()
        f.locale = gb
        f.dateFormat = "d MMM"
        return f
    }()
    private static let fullDayF: DateFormatter = {
        let f = DateFormatter()
        f.locale = gb
        f.dateFormat = "EEE d MMM"
        return f
    }()
    private static let exactF: DateFormatter = {
        let f = DateFormatter()
        f.locale = gb
        f.dateFormat = "EEE d MMM, HH:mm"
        return f
    }()

    /// "now", "2m", "3h", "4d"
    static func ago(_ ms: Millis, now: Millis = .now) -> String {
        let d = max(0, now - ms)
        if d < 90_000 { return "now" }
        if d < H { return "\(Int((d / M).rounded()))m" }
        if d < D { return "\(Int((d / H).rounded()))h" }
        return "\(Int((d / D).rounded()))d"
    }

    /// "just now", "12m ago"
    static func agoText(_ ms: Millis, now: Millis = .now) -> String {
        let a = ago(ms, now: now)
        return a == "now" ? "just now" : "\(a) ago"
    }

    static func clock(_ ms: Millis) -> String { clockF.string(from: ms.date) }
    static func dayLabel(_ ms: Millis) -> String { dayMonthF.string(from: ms.date) }
    static func exact(_ ms: Millis) -> String { exactF.string(from: ms.date) }
    static func weekday(_ ms: Millis) -> String { weekdayF.string(from: ms.date) }

    /// Mail-list time: "08:41" today, "Thu" this week, "12 Nov" before that.
    static func mailTime(_ ms: Millis, now: Millis = .now) -> String {
        let cal = Calendar.current
        if cal.isDate(ms.date, inSameDayAs: now.date) { return clock(ms) }
        if now - ms < 6 * D { return weekday(ms) }
        return dayLabel(ms)
    }

    /// Reader time: "Fri 17:18", or "12 Nov 09:12" when older.
    static func readerTime(_ ms: Millis, now: Millis = .now) -> String {
        let cal = Calendar.current
        if cal.isDate(ms.date, inSameDayAs: now.date) { return "Today \(clock(ms))" }
        if now - ms < 6 * D { return "\(weekday(ms)) \(clock(ms))" }
        return "\(dayLabel(ms)) \(clock(ms))"
    }

    /// When something happens next: "21:30" if today, else "Mon 09:00", else "12 Dec".
    static func when(_ ms: Millis, now: Millis = .now) -> String {
        let cal = Calendar.current
        if cal.isDate(ms.date, inSameDayAs: now.date) { return clock(ms) }
        if ms - now < 7 * D { return "\(weekday(ms)) \(clock(ms))" }
        return dayLabel(ms)
    }

    /// 3_800_000 -> "3.8M", 920_000 -> "920K"
    static func tokens(_ n: Double) -> String {
        func trim(_ v: Double) -> String {
            if v >= 100 { return String(Int(v.rounded())) }
            let s = String(format: "%.1f", v)
            return s.hasSuffix(".0") ? String(s.dropLast(2)) : s
        }
        if n >= 1e9 { return "\(trim(n / 1e9))B" }
        if n >= 1e6 { return "\(trim(n / 1e6))M" }
        if n >= 1e3 { return "\(Int((n / 1e3).rounded()))K" }
        return String(Int(n.rounded()))
    }

    static func percent(_ f: Double) -> String { "\(Int((f * 100).rounded()))%" }

    /// Elapsed time: "<1m", "41m", "1h 12m", "2d 3h".
    static func duration(_ ms: Double) -> String {
        let m = Int(max(0, ms) / M)
        if m < 1 { return "<1m" }
        if m < 60 { return "\(m)m" }
        let h = m / 60
        if h < 24 { return m % 60 > 0 ? "\(h)h \(m % 60)m" : "\(h)h" }
        let d = h / 24
        return h % 24 > 0 ? "\(d)d \(h % 24)h" : "\(d)d"
    }

    /// Uptime from seconds.
    static func uptime(_ sec: Double) -> String {
        let m = Int(sec / 60)
        if m < 60 { return "\(max(1, m))m" }
        return duration(sec * 1000)
    }

    /// "13.3 MB"
    static func bytes(_ n: Double) -> String {
        func one(_ v: Double) -> String {
            let s = String(format: "%.1f", v)
            return s.hasSuffix(".0") ? String(s.dropLast(2)) : s
        }
        if n >= 1e12 { return "\(one(n / 1e12)) TB" }
        if n >= 1e9 { return "\(one(n / 1e9)) GB" }
        if n >= 1e6 { return "\(one(n / 1e6)) MB" }
        if n >= 1e3 { return "\(Int((n / 1e3).rounded())) KB" }
        return "\(Int(n.rounded())) B"
    }

    /// "9.4 of 31 GB"
    static func usedOf(_ used: Double, _ total: Double) -> String {
        let GiB: Double = 1024 * 1024 * 1024
        let tb = total >= 1000 * GiB
        let unit = tb ? GiB * 1024 : GiB
        let u = used / unit, t = total / unit
        func one(_ v: Double) -> String {
            let s = String(format: "%.1f", v)
            return s.hasSuffix(".0") ? String(s.dropLast(2)) : s
        }
        let fu = u >= 100 ? String(Int(u.rounded())) : one(u)
        let ft = t >= 10 ? String(Int(t.rounded())) : one(t)
        return "\(fu) of \(ft) \(tb ? "TB" : "GB")"
    }

    static func initials(_ name: String) -> String {
        name.split(whereSeparator: { $0.isWhitespace })
            .prefix(2)
            .compactMap { $0.first.map { String($0).uppercased() } }
            .joined()
    }

    /// "Today 12:45", "Tomorrow", "Wed 2 Dec" and how urgent that is.
    /// "$200", "$6.67". Prices are in the board's currency, dollars, like the web board.
    /// API-price cost: cents under $10 ("$3.42"), otherwise whole dollars ("$5,006").
    static func apiCost(_ n: Double) -> String {
        if n < 10 { return String(format: "$%.2f", n) }
        return "$" + Int(n.rounded()).formatted(.number.grouping(.automatic).locale(Locale(identifier: "en_US")))
    }

    /// Chart axis: "$400", "$1.5k".
    static func apiCostShort(_ n: Double) -> String {
        if n >= 1000 {
            let s = String(format: "%.1f", n / 1000)
            return "$" + (s.hasSuffix(".0") ? String(s.dropLast(2)) : s) + "k"
        }
        return "$" + String(Int(n.rounded()))
    }

    static func money(_ n: Double, cents: Bool? = nil) -> String {
        let showCents = cents ?? (n.rounded() != n)
        return "$" + (showCents ? String(format: "%.2f", n) : String(Int(n.rounded())))
    }

    /// `short` gives "Mon 12:45" or "30 Nov" for narrow rows.
    static func due(_ due: Millis, now: Millis = .now, short: Bool = false) -> (text: String, tone: Tone) {
        let cal = Calendar.current
        let days = cal.dateComponents([.day], from: cal.startOfDay(for: now.date), to: cal.startOfDay(for: due.date)).day ?? 0
        let comps = cal.dateComponents([.hour, .minute], from: due.date)
        let hasTime = (comps.hour ?? 0) != 0 || (comps.minute ?? 0) != 0
        let time = hasTime ? " \(clock(due))" : ""
        if due < now && days <= 0 && (!hasTime || days < 0) { return (days == 0 ? "Today" : "Overdue", .bad) }
        if days == 0 { return ("Today\(time)", .warn) }
        if days == 1 { return ("Tomorrow\(time)", .warn) }
        let tone: Tone = days <= 3 ? .warn : .normal
        if short { return (days <= 6 ? "\(weekdayF.string(from: due.date))\(time)" : dayMonthF.string(from: due.date), tone) }
        return ("\(fullDayF.string(from: due.date))\(time)", tone)
    }
}

// MARK: - Limits

struct Pace {
    /// How far through the window we are, 0...1.
    var elapsed: Double
    /// Using faster than the window allows.
    var ahead: Bool
    /// When the limit will be hit at this rate, if before the reset.
    var runsOutAt: Millis?

    /// Compare how much of a limit is used against how much of its window has passed.
    init(_ w: LimitWindow, now: Millis = .now) {
        guard w.resetsAt > 0 else {
            elapsed = 0; ahead = false; runsOutAt = nil
            return
        }
        let length = w.hours * 3_600_000
        let start = w.resetsAt - length
        elapsed = min(1, max(0, (now - start) / length))
        guard w.used > 0, elapsed > 0 else {
            ahead = false; runsOutAt = nil
            return
        }
        let rate = w.used / (now - start)
        let out = now + (1 - w.used) / rate
        ahead = elapsed >= 0.1 && w.used < 1 && w.used > elapsed + 0.05 && out < w.resetsAt
        runsOutAt = ahead ? out : nil
    }
}

extension Array where Element == Subscription {
    /// The window closest to its limit across subscriptions that report usage.
    var tightest: (sub: Subscription, window: LimitWindow)? {
        var best: (Subscription, LimitWindow)?
        for s in self where !s.isPaused && !s.noData {
            for w in s.windows where best == nil || w.used > best!.1.used {
                best = (s, w)
            }
        }
        return best.map { (sub: $0.0, window: $0.1) }
    }
}

extension Double {
    var clamped01: Double { Swift.min(1, Swift.max(0, self)) }
}
