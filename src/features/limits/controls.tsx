import { motion } from "motion/react";
import { Switch } from "radix-ui";
import { forwardRef, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { spring } from "@/lib/motion";

/** Compact one-tap choice with a sliding pill. Arrow keys move the choice. */
export function Choice<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: { value: T; label: string }[];
  value: T | undefined;
  onChange: (value: T) => void;
  label: string;
}) {
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = items.findIndex((i) => i.value === value);
  const move = (dir: number) => {
    const next = (Math.max(0, index) + dir + items.length) % items.length;
    onChange(items[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex max-w-full flex-wrap gap-0.5 rounded-md bg-white/[0.05] p-0.5"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") (e.preventDefault(), move(1));
        if (e.key === "ArrowLeft" || e.key === "ArrowUp") (e.preventDefault(), move(-1));
      }}
    >
      {items.map((item, i) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="radio"
            aria-checked={active}
            tabIndex={active || (index === -1 && i === 0) ? 0 : -1}
            onClick={() => onChange(item.value)}
            data-plan-choice={item.value}
            className={cn(
              "relative h-7 whitespace-nowrap rounded-[6px] px-2.5 text-xs font-medium transition-colors duration-150",
              active ? "text-t1" : "text-t3 hover:text-t1",
            )}
          >
            {active && (
              <motion.span
                layoutId={`choice-${id}`}
                className="absolute inset-0 rounded-[6px] bg-white/[0.12]"
                transition={spring.snappy}
              />
            )}
            <span className="relative">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Multi-select row of toggles (aria-pressed). */
export function Toggles<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: { value: T; label: string }[];
  value: T[];
  onChange: (value: T[]) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {items.map((item) => {
        const on = value.includes(item.value);
        const last = on && value.length === 1;
        return (
          <motion.button
            key={item.value}
            type="button"
            aria-pressed={on}
            aria-disabled={last}
            title={last ? "Keep at least one" : undefined}
            whileTap={last ? undefined : { scale: 0.96 }}
            transition={spring.snappy}
            onClick={() => !last && onChange(on ? value.filter((v) => v !== item.value) : [...value, item.value])}
            data-window-toggle={item.value}
            className={cn(
              "h-7 rounded-md px-2.5 text-xs font-medium transition-colors duration-150",
              on ? "bg-white/[0.12] text-t1" : "text-t3 shadow-[inset_0_0_0_1px_var(--color-line-2)] hover:text-t1",
            )}
          >
            {item.label}
          </motion.button>
        );
      })}
    </div>
  );
}

const fieldBase =
  "flex h-8 items-center rounded-md px-2 text-sm transition-colors duration-150 hover:bg-hover focus-within:bg-fill focus-within:hover:bg-fill";

/** Inline text field that reads as text until hovered or focused. */
export const TextField = forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { wrapClassName?: string }
>(function TextField({ wrapClassName, className, ...rest }, ref) {
  return (
    <div className={cn(fieldBase, wrapClassName)}>
      <input
        ref={ref}
        {...rest}
        className={cn("w-full min-w-0 bg-transparent text-t1 outline-none placeholder:text-t4", className)}
      />
    </div>
  );
});

/** Dollar amount per month. Applies as you type; empty means unknown. */
export function PriceField({
  id,
  value,
  onChange,
  placeholder = "None",
}: {
  id?: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  placeholder?: string;
}) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  useEffect(() => {
    const parsed = text.trim() === "" ? undefined : Number(text);
    if (parsed !== value) setText(value === undefined ? "" : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className={cn(fieldBase, "w-fit gap-1")}>
      <span className={cn("text-sm", text ? "text-t2" : "text-t4")}>$</span>
      <input
        id={id}
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          const v = e.target.value.replace(/[^0-9.]/g, "");
          setText(v);
          const n = Number(v);
          if (v === "") onChange(undefined);
          else if (Number.isFinite(n)) onChange(n);
        }}
        style={{ width: `${Math.max(text.length, placeholder.length, 2) + 0.5}ch` }}
        className="min-w-0 bg-transparent text-sm tabular-nums text-t1 outline-none placeholder:text-t4"
        data-price-input
      />
      <span className="text-sm text-t3">a month</span>
    </div>
  );
}

/** Native date input, styled to sit with the other fields. */
export function DateField({ id, value, onChange }: { id?: string; value: string; onChange: (v: string) => void }) {
  return (
    <input
      id={id}
      type="date"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{ colorScheme: "dark" }}
      className={cn(
        fieldBase,
        "w-fit bg-transparent tabular-nums text-t1 outline-none focus:bg-fill [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-40 hover:[&::-webkit-calendar-picker-indicator]:opacity-80",
      )}
      data-renews-input
    />
  );
}

export function Toggle({
  id,
  checked,
  onCheckedChange,
}: {
  id?: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <Switch.Root
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
      className="relative h-[18px] w-[30px] shrink-0 rounded-full bg-fill-2 transition-colors duration-150 data-[state=checked]:bg-white"
      data-pause-switch
    >
      <Switch.Thumb className="block size-3.5 translate-x-0.5 rounded-full bg-white transition-[transform,background-color] duration-200 ease-[var(--ease-out)] data-[state=checked]:translate-x-[14px] data-[state=checked]:bg-black" />
    </Switch.Root>
  );
}
