import type { Transition, Variants } from "motion/react";

/**
 * One motion vocabulary for the whole app. Use these instead of ad-hoc
 * durations so everything moves the same way.
 */
export const spring = {
  /** Default for UI: presses, pills, toggles, small moves. */
  snappy: { type: "spring", stiffness: 520, damping: 40, mass: 0.8 } as Transition,
  /** Panels, sheets, the chat dock, layout shifts. */
  smooth: { type: "spring", stiffness: 340, damping: 36, mass: 0.9 } as Transition,
  /** Data: bars growing, meters filling. Slower, no bounce. */
  data: { type: "spring", stiffness: 140, damping: 24, mass: 1 } as Transition,
};

export const easeOut = [0.2, 0.8, 0.2, 1] as const;

export const fade: Transition = { duration: 0.16, ease: easeOut };

/** Parent that reveals its children one after another. */
export const stagger = (delayChildren = 0.03, staggerChildren = 0.028): Variants => ({
  hidden: {},
  show: { transition: { delayChildren, staggerChildren } },
});

/** Child of `stagger`: rises 6px while fading in. */
export const rise: Variants = {
  hidden: { opacity: 0, y: 6 },
  show: { opacity: 1, y: 0, transition: { duration: 0.32, ease: easeOut } },
};

/** List rows that can be removed: collapses height on exit. */
export const collapse: Variants = {
  hidden: { opacity: 0, height: 0 },
  show: { opacity: 1, height: "auto", transition: spring.smooth },
  exit: { opacity: 0, height: 0, transition: { duration: 0.2, ease: easeOut } },
};

/**
 * Tab change. The new page glides in from the side of the tab it belongs to
 * while the old one fades out underneath; no blank frame in between.
 * `custom` is the direction: 1 moving right, -1 moving left.
 */
export const page: Variants = {
  enter: (d: number) => ({ opacity: 0, x: d * 18, filter: "blur(3px)" }),
  center: {
    opacity: 1,
    x: 0,
    filter: "blur(0px)",
    transition: { x: spring.smooth, opacity: { duration: 0.26, ease: easeOut }, filter: { duration: 0.22, ease: easeOut } },
  },
  leave: (d: number) => ({
    opacity: 0,
    x: d * -10,
    filter: "blur(2px)",
    pointerEvents: "none",
    transition: { duration: 0.16, ease: easeOut },
    transitionEnd: { display: "none" },
  }),
};

/** Switching between items in a reader (mails): a short cross-fade with a nudge in the direction of travel. */
export const swap: Variants = {
  enter: (d: number) => ({ opacity: 0, y: d * 10, filter: "blur(2px)" }),
  center: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { y: spring.smooth, opacity: { duration: 0.22, ease: easeOut }, filter: { duration: 0.18, ease: easeOut } },
  },
  leave: (d: number) => ({ opacity: 0, y: d * -6, pointerEvents: "none", transition: { duration: 0.12, ease: easeOut } }),
};
