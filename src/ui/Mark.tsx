/**
 * The Logios mark: the disc, set in a 7×7 grid of cells like a character on a
 * terminal, with the bite out of its upper right.
 */
export const MARK_GRID = [
  "..XXX..",
  ".XXX.X.",
  "XXXX..X",
  "XXXXXXX",
  "XXXXXXX",
  ".XXXXX.",
  "..XXX..",
] as const;

const CELL = 24 / 7;
const GAP = CELL * 0.16;
const SIDE = CELL - GAP;
const CELLS = MARK_GRID.flatMap((row, y) =>
  [...row].flatMap((c, x) =>
    c === "X"
      ? [
          {
            x: x * CELL + GAP / 2,
            y: y * CELL + GAP / 2,
            key: `${x}-${y}`,
            delay:
              Math.round(Math.hypot(x - 3, y - 3) * 80 + (x - y) * 11) + "ms",
          },
        ]
      : [],
  ),
);

export function Mark({
  size = 20,
  className,
  fill = "#fff",
  reveal = false,
}: {
  size?: number;
  className?: string;
  fill?: string;
  reveal?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      aria-hidden
      fill={fill}
    >
      {CELLS.map((c) => (
        <rect
          key={c.key}
          style={
            reveal
              ? ({ "--cell-delay": c.delay } as React.CSSProperties)
              : undefined
          }
          x={c.x}
          y={c.y}
          width={SIDE}
          height={SIDE}
          rx={SIDE * 0.22}
        />
      ))}
    </svg>
  );
}
