import { useEffect, useState } from "react";
import type { AI } from "@/app/Models";
import { followReply, json, post } from "@/lib/api";
import { settings } from "@/lib/services";
import { Button } from "@/ui";

export function SizePicker({
  size,
  change,
  disabled,
  label = "Widget size",
}: {
  size: string;
  change: (size: string) => void;
  disabled: boolean;
  label?: string;
}) {
  return (
    <select
      aria-label={label}
      value={size}
      disabled={disabled}
      className="bg-bg border border-line rounded-md text-sm p-1 min-w-0"
      onChange={(e) => change(e.target.value)}
    >
      <option value="small">Small</option>
      <option value="medium">Medium</option>
      <option value="large">Large</option>
    </select>
  );
}

export function WidgetRequest({
  widget,
  busy,
  working,
  saved,
  cancel,
  defaults,
  refresh,
}: {
  defaults?: AI;
  refresh?: () => void;
  widget?: { id: string; title: string; size: string };
  busy: boolean;
  working: (busy: boolean) => void;
  saved: () => void;
  cancel?: () => void;
}) {
  const [loaded, models] = useState<AI>();
  const ai = defaults ?? loaded;
  const [text, edit] = useState("");
  const [size, resize] = useState(widget?.size ?? "medium");
  const [error, warn] = useState("");
  const [enable, allow] = useState(false);
  const [sending, send] = useState(false);
  useEffect(() => {
    if (defaults) return;
    const controller = new AbortController();
    json<AI>("/api/chat/models", { signal: controller.signal })
      .then(models)
      .catch(() => {
        if (!controller.signal.aborted)
          warn("Couldn’t load AI defaults. Check your connection.");
      });
    return () => controller.abort();
  }, [defaults]);
  const route = ai?.separateWidgets ? ai.routes.widgets : ai?.routes.chat;
  const needsModel = !route || route === "off";
  const model = ai?.models.find(
    (m) =>
      m.id === (needsModel && ai.separateWidgets ? ai.routes.chat : route) &&
      !(m.id === "hermes" && ai.needsStarter),
  );
  async function submit() {
    if (busy || !text.trim() || !model || (needsModel && !enable)) return;
    working(true);
    send(true);
    warn("");
    try {
      if (needsModel) {
        // This endpoint replaces all routes. Preserve other choices, including
        // changes made from another device while the editor was open.
        const current = await json<AI>("/api/chat/models");
        if (
          (current.routes.widgets && current.routes.widgets !== "off") ||
          current.routes.chat !== model.id
        ) {
          models(current);
          refresh?.();
          allow(false);
          throw Error("AI defaults changed. Check the model and try again.");
        }
        const routes = { ...current.routes, widgets: model.id };
        await json("/api/models", {
          method: "PUT",
          body: JSON.stringify(routes),
        });
        models({ ...current, routes });
        refresh?.();
      }
      const id =
        "widget-" + crypto.getRandomValues(new Uint32Array(4)).join("-");
      await post("/api/widgets/ask", {
        id,
        text: text.trim(),
        size,
        widget: widget?.id,
      });
      // Acceptance only starts the run. The server publishes the new layout
      // before its terminal event, including when we reconnect after sleep.
      let failure = "";
      await followReply(id, (event) => {
        if (event.type === "error") failure = event.message;
        if (
          (event.type === "state" || event.type === "done") &&
          (event.failed || event.stopped)
        )
          failure = event.text || "The widget wasn’t saved. Try again.";
      });
      if (failure) throw Error(failure);
      edit("");
      saved();
      window.dispatchEvent(new Event("widgets-changed"));
    } catch (e) {
      warn((e as Error).message || "Couldn’t save your widget. Try again.");
    } finally {
      working(false);
      send(false);
    }
  }
  return (
    <form
      className="grid gap-3 min-w-0"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="grid gap-2 font-medium break-words min-w-0">
        {widget ? "Change " + widget.title : "Describe your widget"}
        <textarea
          required
          maxLength={1200}
          rows={3}
          disabled={busy}
          className="rounded-lg bg-bg border border-line p-3 w-full text-base font-normal"
          value={text}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder={
            widget
              ? "Add a reminder to pack my charger…"
              : "Make a packing list for a weekend cycling trip…"
          }
        />
      </label>
      {model && needsModel ? (
        <label className="flex items-start gap-2 text-sm text-t2">
          <input
            type="checkbox"
            className="mt-1 accent-white"
            checked={enable}
            disabled={busy}
            onChange={(e) => allow(e.target.checked)}
          />
          Use {model.label} for Home widgets. This saves your choice in AI
          defaults.
        </label>
      ) : model ? (
        <p className="text-sm text-t2">
          {model.label} will{" "}
          {widget ? "update this widget" : "create a static widget"} on Home and
          iPhone.
        </p>
      ) : ai ? (
        <div className="flex flex-wrap gap-2 items-center text-sm text-t2">
          Choose a {ai.separateWidgets ? "Home widgets" : "chat"} model first.
          <Button onClick={() => settings("models")}>AI defaults</Button>
        </div>
      ) : (
        !error && <p role="status">Checking AI defaults…</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <SizePicker size={size} change={resize} disabled={busy} />
        {cancel && (
          <Button className="ml-auto" disabled={busy} onClick={cancel}>
            Cancel
          </Button>
        )}
        <Button
          type="submit"
          className={cancel ? "" : "ml-auto"}
          variant="solid"
          size="md"
          disabled={busy || !text.trim() || !model || (needsModel && !enable)}
        >
          {sending ? "Working…" : widget ? "Save changes" : "Create widget"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-warn">
          {error}
        </p>
      )}
    </form>
  );
}
