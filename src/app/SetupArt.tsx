import { useState, useRef } from "react";
import { Copy, Check } from "lucide-react";
import { Button, Mark } from "@/ui";

// Shared line drawings for the server check and the per-machine install guide.
export function SetupArt({
  scene,
  connected = false,
  device,
}: {
  scene:
    | "ssh"
    | "tailscale"
    | "folder"
    | "check"
    | "install"
    | "status"
    | "connect";
  connected?: boolean;
  device?: "mac" | "linux";
}) {
  const network = scene === "ssh" || scene === "tailscale";
  return (
    <svg
      viewBox="0 0 320 132"
      className="w-full max-w-[320px] mx-auto"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden
    >
      <g transform="translate(9 26)" opacity={device === "linux" ? 0.3 : 1}>
        <rect x="9" width="108" height="71" rx="6" fill="var(--color-bg)" />
        <path d="M9 71 1 79q0 4 6 4h112q6 0 6-4l-8-8M51 75h24" />
        {network || scene === "connect" ? (
          <g transform="translate(48 20)" stroke="none">
            <Mark size={30} />
          </g>
        ) : (
          <g>
            <path d="M30 27l9 8-9 8m16 0h14" strokeWidth="3" />
            <path d="M66 43h19" className="text-t3" />
          </g>
        )}
      </g>
      <path d="M137 62h26m22 0h22" strokeDasharray="2 5" className="text-t3" />
      {connected ? (
        <g className="text-ok">
          <circle cx="173" cy="62" r="11" />
          <path d="m168 62 3 3 6-6" />
        </g>
      ) : scene === "tailscale" ? (
        <g stroke="none">
          {Array.from({ length: 9 }, (_, i) => (
            <circle
              key={i}
              cx={165 + 8 * (i % 3)}
              cy={54 + 8 * Math.floor(i / 3)}
              r="3"
              fill="currentColor"
              opacity={(i >= 3 && i <= 5) || i === 7 ? 1 : 0.3}
            />
          ))}
        </g>
      ) : (
        <path d="M164 62h16m-6-6 6 6-6 6" className="text-t2" />
      )}
      {network || scene === "connect" ? (
        <g transform="translate(216 22)" opacity={device === "mac" ? 0.3 : 1}>
          {[0, 1, 2].map((i) => (
            <g key={i} transform={"translate(0 " + i * 28 + ")"}>
              <rect width="84" height="23" rx="5" fill="var(--color-bg)" />
              <path d="M10 9v5m5-5v5m5-5v5" className="text-t2" />
              <circle
                cx="72"
                cy="11.5"
                r="2.6"
                stroke="none"
                fill="currentColor"
                className={connected ? "text-ok" : "text-t2"}
              />
            </g>
          ))}
        </g>
      ) : scene === "folder" ? (
        <g transform="translate(215 25)">
          <path d="M0 64V12q0-5 5-5h28l8 9h36q6 0 6 6v42q0 5-5 5H5q-5 0-5-5ZM1 26h81" />
          <path d="M42 35v23m-9-9 9 9 9-9" />
        </g>
      ) : scene === "install" ? (
        <g transform="translate(214 17)">
          {[
            [0, 36],
            [44, 36],
            [22, 0],
          ].map(([x, y]) => (
            <g key={x} transform={"translate(" + x + " " + y + ")"}>
              <path
                d="M0 12 21 1l21 11v24L21 48 0 36Z"
                fill="var(--color-card)"
              />
              <path d="m0 12 21 12 21-12m-21 12v24M10 7l21 11v9" />
            </g>
          ))}
        </g>
      ) : (
        <g transform="translate(224 22)">
          <rect width="66" height="82" rx="6" />
          {[0, 1, 2].map((i) => (
            <g key={i} transform={"translate(12 " + (18 + 22 * i) + ")"}>
              <path d="m0 0 4 4 8-9" />
              <path d="M21 0h19" className="text-t2" />
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}

export function Command({ value }: { value: string }) {
  return <CommandLine key={value} value={value} />;
}
function CommandLine({ value }: { value: string }) {
  const [state, set] = useState<"idle" | "copied" | "select">("idle");
  const field = useRef<HTMLElement>(null);
  return (
    <div className="flex items-start gap-2 p-3 bg-raise rounded-lg border border-line-2 min-w-0">
      <code
        ref={field}
        tabIndex={0}
        className="text-sm leading-6 flex-1 select-all text-t1 min-w-0 [overflow-wrap:anywhere]"
      >
        {value}
      </code>
      <Button
        aria-live="polite"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set("copied");
          } catch {
            if (field.current) {
              field.current.focus();
              window.getSelection()?.selectAllChildren(field.current);
            }
            set("select");
          }
        }}
      >
        {state === "copied" ? <Check size={14} /> : <Copy size={14} />}
        {state === "idle" ? "Copy" : state === "copied" ? "Copied" : "Press ⌘C"}
      </Button>
    </div>
  );
}
