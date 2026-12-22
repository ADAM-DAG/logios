import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";

/*
 * Logios's ASCII art: the mark as a lit sphere drawn in type, with the same
 * bite out of its upper right. Characters run from sparse to dense with the
 * light, which comes from the upper left.
 */

const RAMP = " .,:;-=+*#%@";
// Monospace cells are taller than wide; this keeps the sphere round.
const ASPECT = 0.56;

// The bite, in unit-disc coordinates (matches the mark's notch).
const BITE = { x: 0.42, y: -0.4, r: 0.31 };
const LIGHT = (() => {
  const l = [-0.55, -0.62, 0.56];
  const n = Math.hypot(...l);
  return l.map((v) => v / n);
})();

function shade(u: number, v: number) {
  const d = u * u + v * v;
  if (d > 1) return -1;
  if ((u - BITE.x) ** 2 + (v - BITE.y) ** 2 < BITE.r ** 2) return -1;
  const z = Math.sqrt(1 - d);
  const lit = Math.max(0, u * LIGHT[0] + v * LIGHT[1] + z * LIGHT[2]);
  return 0.12 + 0.88 * lit ** 1.2;
}

/** The sphere as lines of text, `rows` tall. */
export function sphere(rows: number) {
  const cols = Math.round(rows / ASPECT);
  const lines: string[] = [];
  const S = 3; // supersampling per cell, for soft edges
  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      let hit = 0;
      for (let i = 0; i < S; i++)
        for (let j = 0; j < S; j++) {
          const u = ((c + (i + 0.5) / S) / cols) * 2 - 1;
          const v = ((r + (j + 0.5) / S) / rows) * 2 - 1;
          const b = shade(u * 1.04, v * 1.04);
          if (b >= 0) {
            sum += b;
            hit++;
          }
        }
      const coverage = hit / (S * S);
      const level = hit ? (sum / hit) * Math.min(1, coverage * 1.6) : 0;
      line += RAMP[Math.min(RAMP.length - 1, Math.round(level * (RAMP.length - 1)))];
    }
    lines.push(line.replace(/\s+$/, ""));
  }
  return lines.join("\n");
}

const NOISE = "!<>-_\\/[]{}=+*^?#%@$&";
const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Text that arrives scrambled and settles character by character.
 * Spaces and line breaks never scramble, so the shape holds while it decodes.
 */
export function useDecode(target: string, { duration = 700, run = true, from }: { duration?: number; run?: boolean; from?: string } = {}) {
  const [text, setText] = useState(() => (run && !reduced() ? scramble(target, 0, from) : target));
  const raf = useRef(0);
  useEffect(() => {
    if (!run || reduced()) {
      setText(target);
      return;
    }
    // Each character settles at its own moment, roughly left to right.
    const settle = [...target].map((_, i) => (i / Math.max(1, target.length)) * 0.55 + Math.random() * 0.45);
    const start = performance.now();
    let last = 0;
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // ~30 fps is plenty for type and keeps big art cheap.
      if (now - last > 32 || t === 1) {
        last = now;
        setText([...target].map((ch, i) => (t >= settle[i] || /\s/.test(ch) ? ch : (from?.[i] && t < settle[i] * 0.5 ? from[i] : NOISE[(Math.random() * NOISE.length) | 0]))).join(""));
      }
      if (t < 1) raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf.current);
  }, [target, duration, run, from]);
  return text;
}

function scramble(target: string, _t: number, from?: string) {
  return [...target].map((ch, i) => (/\s/.test(ch) ? ch : (from?.[i] ?? NOISE[(i * 7) % NOISE.length]))).join("");
}

/** The ASCII sphere. Decodes into place when it mounts. */
export function AsciiMark({ rows = 14, className, decode = true, duration = 900 }: { rows?: number; className?: string; decode?: boolean; duration?: number }) {
  const art = useMemo(() => sphere(rows), [rows]);
  const text = useDecode(art, { duration, run: decode });
  return (
    <pre aria-hidden className={cn("select-none font-mono leading-none tracking-normal text-t3", className)}>
      {text}
    </pre>
  );
}

const LATIN = "logios";
const GREEK = "λόγιος";

/**
 * "logios", which on hover briefly turns back into λόγιος and resolves letter
 * by letter. Each Greek letter lines up with its Latin one.
 */
export function Wordmark({ className }: { className?: string }) {
  const [shown, setShown] = useState(LATIN);
  const timers = useRef<number[]>([]);
  const clear = () => {
    timers.current.forEach(window.clearTimeout);
    timers.current = [];
  };
  useEffect(() => clear, []);
  const play = () => {
    if (reduced()) return;
    clear();
    setShown(GREEK);
    const order = [...LATIN].map((_, i) => i).sort(() => Math.random() - 0.5);
    order.forEach((i, n) => {
      timers.current.push(
        window.setTimeout(() => setShown((s) => s.slice(0, i) + LATIN[i] + s.slice(i + 1)), 260 + n * 70),
      );
    });
  };
  return (
    <span onMouseEnter={play} className={cn("inline-flex font-mono tracking-[-0.02em]", className)} aria-label="Logios">
      {[...shown].map((ch, i) => (
        <span key={i} aria-hidden className="inline-block w-[1ch] text-center">
          {ch}
        </span>
      ))}
    </span>
  );
}
