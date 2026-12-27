import { ChevronRight, Plus } from "lucide-react";
import { icons } from "@/lib/services";
import type { IntegrationItem } from "./Integration";

export const configured = (s: IntegrationItem) =>
  s.status !== "unknown" || !!s.paused || !!s.installed;
export function ServiceButton({
  item,
  open,
  toggle,
}: {
  item: IntegrationItem & { needsKey?: boolean };
  open: boolean;
  toggle: () => void;
}) {
  const Icon = icons[item.id] ?? icons.custom;
  const active = configured(item);
  const reachOnly =
    item.needsKey ||
    ["hermes", "ollama", "compatible", "speech"].includes(item.id);
  const speech = item.id === "speech";
  const state = speech
    ? item.status === "up"
      ? item.managed
        ? "Running"
        : "Connected"
      : item.status === "down"
        ? "Offline"
        : item.docker
          ? "Not installed"
          : "Not connected"
    : item.paused
      ? "Paused"
      : item.shortcut
        ? "Shortcut"
        : item.status === "down"
          ? "Offline"
          : item.partial
            ? "Partial"
            : item.status === "up"
              ? reachOnly
                ? "Reachable"
                : "Connected"
              : "Installed";
  return (
    <button
      className="flex items-center px-4 py-3.5 gap-3 w-full rounded-xl text-left hover:bg-card-hover"
      data-active={active}
      aria-expanded={open}
      onClick={toggle}
    >
      <Icon size={19} className="text-t2 shrink-0" strokeWidth={1.6} />
      <span className="min-w-0 flex-1">
        <span className="block font-medium [overflow-wrap:anywhere]">
          {item.name}
        </span>
        {(active || open) && (
          <span
            className="block text-xs text-t2 truncate"
            title={
              speech && item.managed ? "Whisper on this server" : item.detail
            }
          >
            {speech && item.managed ? "Whisper on this server" : item.detail}
          </span>
        )}
      </span>
      {(active || speech) && (
        <span className="flex items-center gap-2 text-xs text-t2">
          {item.status !== "unknown" && !item.shortcut && !item.paused && (
            <span
              className={
                "size-1.5 rounded-full " +
                (item.status === "down" || item.partial || item.needsKey
                  ? "bg-warn"
                  : reachOnly && !speech
                    ? "bg-t2"
                    : "bg-ok")
              }
            />
          )}
          {state}
        </span>
      )}
      {active || open || speech ? (
        <ChevronRight
          className={"text-t2 " + (open ? "rotate-90" : "")}
          size={14}
        />
      ) : (
        <Plus className="text-t2" size={15} />
      )}
    </button>
  );
}
