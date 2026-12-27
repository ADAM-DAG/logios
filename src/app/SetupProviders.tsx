import { ChevronRight, Plug } from "lucide-react";
import { motion } from "motion/react";
import { icons } from "@/lib/services";
import { spring } from "@/lib/motion";
import { ProviderIcon } from "@/ui";
import type { AI } from "./Models";

const providers = [
  ["chatgpt", "ChatGPT", "Sign in with your plan"],
  ["hermes", "Hermes", "Connect or install your agent"],
  ["ollama", "Ollama", "Use a local model"],
  ["compatible", "Other provider", "LM Studio or a compatible API"],
];

export function setupModels(ai: AI, id: string) {
  return ai.models.filter(
    (m) =>
      !(ai.needsStarter && m.id === "hermes") &&
      m.id.split(":")[0] === (id === "ollama" ? "local" : id),
  );
}

export function SetupProviders({
  ai,
  selected,
  pick,
  busy,
}: {
  ai: AI;
  selected?: string;
  pick: (id: string) => void;
  busy?: boolean;
}) {
  return providers
    .filter(([id]) => id !== "chatgpt" || ai.plan)
    .map(([id, name, detail]) => {
      const Icon = id === "compatible" ? Plug : icons[id];
      const active = selected === id;
      const symbol =
        id === "chatgpt" ? (
          <ProviderIcon
            provider={id}
            color="currentColor"
            className="size-full"
          />
        ) : (
          <Icon size="100%" strokeWidth={1.65} />
        );
      if (selected) {
        return (
          <button
            key={id}
            className="relative flex-1 flex gap-2 h-9 sm:h-10 items-center justify-center whitespace-nowrap font-medium text-xs sm:text-base text-t2 hover:text-t1 aria-pressed:text-t1 transition-colors"
            disabled={busy}
            aria-label={name}
            aria-pressed={active}
            onClick={() => pick(id)}
          >
            {active && (
              <motion.span
                layoutId="setup-provider"
                transition={spring.snappy}
                className="absolute inset-0 rounded-md bg-fill-2"
              />
            )}
            <span className="relative size-[18px] hidden sm:block">
              {symbol}
            </span>
            <span className="relative">
              {id === "compatible" ? (
                <>
                  Other<span className="hidden sm:inline"> provider</span>
                </>
              ) : (
                name
              )}
            </span>
          </button>
        );
      }
      return (
        <motion.button
          key={id}
          disabled={busy}
          aria-label={name}
          onClick={() => pick(id)}
          whileTap={{ scale: 0.98 }}
          transition={spring.snappy}
          className="min-w-0 flex items-center text-left gap-3 px-4 py-3.5 rounded-xl border border-line bg-card transition-colors hover:bg-card-hover hover:border-line-2"
        >
          <span className="size-[22px] shrink-0">{symbol}</span>
          <span className="min-w-0 flex-1">
            <span className="font-medium block">{name}</span>
            <span className="block text-t2 text-sm">
              {setupModels(ai, id).length ? "Ready to help" : detail}
            </span>
          </span>
          <ChevronRight size={16} className="shrink-0 text-t2" />
        </motion.button>
      );
    });
}
