import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, ArrowUpRight, Check } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { easeOut, spring } from "@/lib/motion";
import { useStore } from "@/lib/store";
import type { Mail } from "@/lib/types";
import { Button, Mark, Spinner } from "@/ui";
import { archive, commitReply, discardDraft, replyName, useMailUi } from "./mailUi";

const SUGGESTIONS = ["Shorter", "Warmer", "More formal"];

/**
 * The reply: Hermes's draft or his own. On sample data it is sent from here;
 * live, it is saved as a draft in Logios and sent from there.
 */
export function ReplyEditor({ mail }: { mail: Mail & { draft: string } }) {
  const live = useStore((s) => s.live);
  const updateDraft = useStore((s) => s.updateDraft);
  const sendChat = useStore((s) => s.sendChat);
  const draftWithHermes = useStore((s) => s.draftWithHermes);
  const drafting = !!mail.drafting;
  const sending = useMailUi((s) => s.sendingId === mail.id);
  const saving = useMailUi((s) => s.savingId === mail.id);
  const focusTick = useMailUi((s) => s.focusDraft);
  const [original, setOriginal] = useState(mail.draft);
  const [rewriting, setRewriting] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [focused, setFocused] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const name = replyName(mail);

  // He opened an empty editor and Hermes's draft arrived later: that is Hermes's draft.
  useEffect(() => {
    if (!original && mail.draft && document.activeElement !== area.current) setOriginal(mail.draft);
  }, [mail.draft, original]);
  // Hermes just finished writing or rewriting: what is in the box is now its draft.
  const wasDrafting = useRef(drafting);
  useEffect(() => {
    if (wasDrafting.current && !drafting) setOriginal(mail.draft);
    wasDrafting.current = drafting;
  }, [drafting, mail.draft]);
  const byHermes = original.trim().length > 0;
  const canRewrite = useStore((s) => !s.live || !!s.overview?.mailModel);
  const empty = !mail.draft.trim();
  const saved = live && !!mail.draftSaved;

  // Grow with the text.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [mail.draft]);

  // Write reply: the editor was just opened for him, so he can type straight away.
  useEffect(() => {
    if (useMailUi.getState().focusOnMount !== mail.id) return;
    useMailUi.setState({ focusOnMount: null });
    area.current?.focus({ preventScroll: true });
  }, [mail.id]);

  // R / Enter from the list asks for focus.
  const lastTick = useRef(focusTick);
  useEffect(() => {
    if (focusTick === lastTick.current) return;
    lastTick.current = focusTick;
    const el = area.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focusTick]);

  useEffect(() => {
    if (rewriting) field.current?.focus();
  }, [rewriting]);

  const ask = (text: string) => {
    const t = text.trim();
    if (!t) return;
    // Live: Hermes revises the draft in place. Sample data has no agent behind it.
    if (live) void draftWithHermes(mail.id, t);
    else sendChat(`Rewrite my reply to ${name}: ${t}`);
    setInstruction("");
    setRewriting(false);
  };

  return (
    <motion.div
      data-reply
      animate={sending ? { scale: 0.985 } : { scale: 1 }}
      transition={spring.snappy}
      className={cn(
        "rounded-xl border bg-card transition-colors duration-200",
        focused ? "border-line-2" : "border-line",
      )}
    >
      <div className="flex h-9 items-center gap-2 px-4 pt-1 text-xs text-t3">
        {drafting ? <Spinner size={11} /> : byHermes && <Mark size={12} />}
        <span className="shrink-0">
          {drafting ? (mail.draft.trim() ? "Rewriting" : "Writing a reply") : byHermes ? "Suggested reply" : "Your reply"}
        </span>
        <AnimatePresence>
          {!drafting && byHermes && mail.draft !== original && (
            <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-t4">
              · Edited
            </motion.span>
          )}
        </AnimatePresence>
        <span className="ml-auto truncate text-t4">To {mail.address}</span>
      </div>

      <motion.div
        animate={sending ? { opacity: 0, y: -14 } : { opacity: 1, y: 0 }}
        transition={sending ? { duration: 0.24, ease: easeOut } : spring.smooth}
      >
        <textarea
          ref={area}
          data-draft
          aria-label={`Reply to ${mail.from}`}
          value={mail.draft}
          spellCheck={false}
          disabled={sending || drafting}
          rows={3}
          placeholder={byHermes ? undefined : "Write your reply"}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => updateDraft(mail.id, e.target.value)}
          className={cn(
            "block w-full resize-none overflow-hidden bg-transparent px-4 pb-4 pt-1 text-base leading-[1.65] text-t1 transition-opacity duration-200 placeholder:text-t4 focus-visible:outline-none",
            drafting && "opacity-40",
          )}
        />
      </motion.div>

      <div className="sticky bottom-0 rounded-b-xl border-t border-line bg-card">
        <div className="flex items-center gap-1.5 p-2.5">
          {live ? (
            <AnimatePresence mode="popLayout" initial={false}>
              {saved && mail.url ? (
                <motion.a
                  key="open"
                  href={mail.url}
                  target="_blank"
                  rel="noreferrer"
                  data-action="open-Logios-draft"
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.1 } }}
                  whileTap={{ scale: 0.96 }}
                  transition={spring.snappy}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-white px-3 text-sm font-medium text-black transition-colors duration-150 hover:bg-white/85"
                >
                  Open in Logios
                  <ArrowUpRight size={15} strokeWidth={1.75} />
                </motion.a>
              ) : (
                <motion.span key="save" className="flex" exit={{ opacity: 0, transition: { duration: 0.1 } }}>
                  <Button
                    variant="solid"
                    size="md"
                    data-action="save-draft"
                    disabled={!mail.draft.trim() || saving || saved}
                    onClick={() => commitReply(mail.id)}
                    className={cn("min-w-[112px]", saving && "disabled:opacity-100")}
                  >
                    {saving ? (
                      <>
                        <Spinner size={12} className="border-black/20 border-t-black/80" />
                        Saving
                      </>
                    ) : (
                      <>
                        Save draft
                        <span className="text-xs font-normal text-black/45 max-sm:hidden">⌘↵</span>
                      </>
                    )}
                  </Button>
                </motion.span>
              )}
            </AnimatePresence>
          ) : (
            <Button
              variant="solid"
              size="md"
              data-action="send"
              disabled={!mail.draft.trim()}
              onClick={() => commitReply(mail.id)}
              className={cn("min-w-[92px] overflow-hidden", sending && "disabled:opacity-100")}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                {sending ? (
                  <motion.span
                    key="sent"
                    className="flex items-center gap-1.5"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={spring.snappy}
                  >
                    <motion.span
                      initial={{ scale: 0.4, rotate: -20 }}
                      animate={{ scale: 1, rotate: 0 }}
                      transition={{ type: "spring", stiffness: 600, damping: 22 }}
                      className="flex"
                    >
                      <Check size={15} strokeWidth={2.2} />
                    </motion.span>
                    Sent
                  </motion.span>
                ) : (
                  <motion.span
                    key="send"
                    className="flex items-center gap-2"
                    exit={{ opacity: 0, y: -10, transition: { duration: 0.12 } }}
                  >
                    Send
                    <span className="text-xs font-normal text-black/45 max-sm:hidden">⌘↵</span>
                  </motion.span>
                )}
              </AnimatePresence>
            </Button>
          )}
          <AnimatePresence initial={false}>
            {saved && (
              <motion.span
                key="saved"
                data-draft-saved
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={spring.snappy}
                className="flex shrink-0 items-center gap-1.5 px-1.5 text-sm text-t2"
              >
                <Check size={15} strokeWidth={2} className="text-ok" aria-hidden />
                Draft is in Logios
              </motion.span>
            )}
          </AnimatePresence>
          {canRewrite && <Button
            variant="ghost"
            size="md"
            data-action="rewrite"
            aria-expanded={rewriting}
            disabled={sending || saving || drafting}
            onClick={() => (live && empty ? void draftWithHermes(mail.id) : setRewriting((v) => !v))}
            className={cn(rewriting && "bg-fill text-t1")}
          >
            {live && empty ? "Draft with AI" : "Rewrite"}
          </Button>}
          {!saved && (
            <Button
              variant="ghost"
              size="md"
              data-action="discard"
              disabled={sending || saving}
              onClick={() => (live ? discardDraft(mail.id) : archive(mail.id))}
              className="ml-auto text-t3"
            >
              Discard
            </Button>
          )}
        </div>

        <AnimatePresence initial={false}>
          {rewriting && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1, transition: spring.smooth }}
              exit={{ height: 0, opacity: 0, transition: { duration: 0.16, ease: easeOut } }}
              className="overflow-hidden"
            >
              <form
                className="px-2.5 pb-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  ask(instruction);
                }}
              >
                <div className="flex h-10 items-center gap-2 rounded-lg bg-fill pl-3 pr-1.5 transition-colors focus-within:bg-fill-2">
                  <Mark size={12} className="shrink-0 opacity-70" />
                  <input
                    ref={field}
                    data-rewrite-input
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        setRewriting(false);
                      }
                    }}
                    placeholder="Describe the changes"
                    aria-label="Describe the changes"
                    className="min-w-0 flex-1 bg-transparent text-sm text-t1 placeholder:text-t3 focus-visible:outline-none"
                  />
                  <motion.button
                    type="submit"
                    aria-label="Ask Logios"
                    whileTap={{ scale: 0.92 }}
                    disabled={!instruction.trim()}
                    animate={{ opacity: instruction.trim() ? 1 : 0.35 }}
                    className="grid size-7 place-items-center rounded-md bg-white text-black"
                  >
                    <ArrowUp size={15} strokeWidth={2} />
                  </motion.button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {SUGGESTIONS.map((s, i) => (
                    <motion.div
                      key={s}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22, ease: easeOut, delay: 0.05 + i * 0.035 }}
                    >
                      <Button variant="soft" data-suggestion={s} onClick={() => ask(s)} className="text-t2">
                        {s}
                      </Button>
                    </motion.div>
                  ))}
                </div>
              </form>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
