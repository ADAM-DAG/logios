import { useRef, useState, useEffect, type ReactNode } from "react";
import { motion, MotionConfig } from "motion/react";
import { Tooltip } from "radix-ui";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Bot,
  BookOpen,
  Check,
  ChevronRight,
  Laptop,
  MailPlus,
  MessageCircle,
  Plug,
  Search,
  Server,
  Settings,
  SpellCheck,
  X,
} from "lucide-react";
import { Button, Card, Sheet } from "@/ui";
import { icons } from "@/lib/services";
import { usePhone } from "@/lib/media";
import { page } from "@/lib/motion";
import type { IntegrationItem } from "./Integration";
import { HermesProvider, defaultProvider } from "./HermesProvider";
import { PlanTarget } from "./StackPanel";
import { Machines } from "./Machines";
import { SetupRun, assistantName, type SetupModel } from "./SetupRun";
import type { AI } from "./Models";
import { SetupBrief } from "./SetupBrief";
import { SetupServer } from "./SetupServer";
import { Example } from "./SetupExamples";
import {
  aiTools,
  chooseTool,
  effectiveChoices,
  initialMethod,
  prepare,
  groups,
  setupCommands,
  tools,
  withoutServer,
  type AgentStep,
  type Plan,
  type Tool,
} from "./agentPlan";

const symbols: typeof icons = {
  ...icons,
  models: MessageCircle,
  email: MailPlus,
  notifications: Bell,
  writing: SpellCheck,
};
function Catalog({
  catalog,
  chosen,
  choose,
  assist,
  model,
}: {
  model?: SetupModel;
  catalog: Tool[];
  chosen: Plan["choices"];
  choose: (id: string, value?: string) => void;
  assist: () => void;
}) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const matches = catalog.filter((t) =>
    [t.name, t.detail, t.id, ...t.methods.map((m) => m.label)]
      .join(" ")
      .toLowerCase()
      .includes(query),
  );
  function group({ title, ids }: (typeof groups)[number]) {
    const rows = ids.flatMap((id) => matches.filter((t) => t.id === id));
    if (!rows.length) return null;
    return (
      <section key={title}>
        <h2 className="mb-2 font-medium text-t2">{title}</h2>
        <Card flush className="divide-y divide-line overflow-hidden">
          {rows.map(({ id, name, detail, methods, ready }) => {
            const Icon = symbols[id] ?? Plug;
            const active = !!chosen[id];
            return (
              <motion.button
                key={id}
                type="button"
                aria-pressed={active}
                aria-label={name}
                whileTap={{ scale: 0.985 }}
                onClick={() =>
                  choose(id, active ? undefined : methods[0].value)
                }
                className="w-full text-left flex gap-3 items-center py-2.5 px-4 transition-colors hover:bg-card-hover aria-pressed:bg-raise-3 focus-visible:outline-offset-[-3px]"
              >
                <Icon size={19} strokeWidth={1.65} className="shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{name}</span>
                  <span className="block text-sm text-t2">
                    {id === "mail" && chosen.email
                      ? "Required for Mail in chat"
                      : ready
                        ? "Already connected"
                        : detail}
                  </span>
                </span>
                <span
                  aria-hidden
                  className={
                    "size-[18px] rounded-[5px] shrink-0 grid place-items-center " +
                    (active ? "bg-white text-black" : "border border-t3")
                  }
                >
                  {active && <Check size={13} strokeWidth={3} />}
                </span>
              </motion.button>
            );
          })}
        </Card>
      </section>
    );
  }
  const other = matches.filter(
    (t) => !groups.some((group) => group.ids.includes(t.id)),
  );
  return (
    <>
      <div className="flex items-center gap-3 flex-wrap">
        <h1
          tabIndex={-1}
          className="focus-visible:outline-none max-sm:w-full mr-auto text-2xl sm:text-3xl tracking-tight font-semibold"
        >
          Choose your tools
        </h1>
        <div className="flex min-w-0 flex-1 sm:flex-none sm:w-52 gap-2 items-center text-t2 border border-line-2 bg-raise rounded-md h-9 px-3 focus-within:border-t3">
          <Search size={16} />
          <input
            className="flex-1 w-0 text-t1"
            aria-label="Search tools"
            placeholder="Search tools"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setSearch("");
            }}
          />
          {search && (
            <button aria-label="Clear search" onClick={() => setSearch("")}>
              <X size={15} />
            </button>
          )}
        </div>
        <Button size="md" className="h-9" onClick={assist}>
          <Bot size={17} />
          {model ? assistantName(model.id) : "Set up with AI"}
        </Button>
      </div>
      {!matches.length ? (
        <div
          role="status"
          className="py-12 grid gap-3 justify-items-center text-t2"
        >
          No matching tools
          <Button size="md" onClick={() => setSearch("")}>
            Show all tools
          </Button>
        </div>
      ) : (
        <div className="grid gap-5 mt-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 items-start">
          {group(groups[0])}
          {group(groups[1])}
          <div className="grid gap-4 empty:hidden">
            {group(groups[2])}
            {group(groups[3])}
            {group({ title: "Other tools", ids: other.map((t) => t.id) })}
          </div>
        </div>
      )}
    </>
  );
}

type Selection = ReturnType<typeof prepare>["selected"][number];
function editorFor({ id, method }: Selection) {
  if (id === "speech" && method.value === "local") return "writing";
  return id;
}

function ToolRow({
  tool,
  choose,
  edit,
  review,
  host,
}: {
  tool: Selection;
  choose: (id: string, value?: string) => void;
  edit: (id: string) => void;
  review: (target: string) => void;
  host: string;
}) {
  const { id, name, method, methods, ready } = tool;
  const Icon = symbols[id] ?? Plug;
  const docker = method.value === "mac" || method.value === "ssh";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)_7rem_auto]">
      <div className="flex gap-3 items-center min-w-0">
        <Icon size={18} className="shrink-0 text-t2" />
        <div className="min-w-0 font-medium">
          {name}
          {ready && !docker && (
            <span className="text-sm font-normal text-ok block">Connected</span>
          )}
        </div>
      </div>
      {methods.length > 1 ? (
        <select
          aria-label={name}
          value={method.value}
          className="max-sm:col-span-2 min-w-0 w-full bg-raise border border-line-2 rounded-md p-2 text-sm"
          onChange={(e) => choose(id, e.target.value)}
        >
          {methods.map(({ value, label }) => (
            <option key={value} value={value}>
              {value === "ssh" && host && host.length < 24
                ? "Docker on " + host
                : label}
            </option>
          ))}
        </select>
      ) : (
        <span className="text-t2 max-sm:col-span-2 text-sm">
          {method.label}
        </span>
      )}
      {docker ? (
        <Button
          size="md"
          className="h-9 max-sm:col-span-2"
          aria-label={"Review install for " + name}
          onClick={() => review(method.value)}
        >
          Review <ChevronRight size={14} />
        </Button>
      ) : (
        <Button
          size="md"
          className="h-9 max-sm:col-span-2"
          aria-label={"Set up " + name}
          onClick={() => edit(editorFor(tool))}
        >
          {ready
            ? "Manage"
            : method.value === "existing"
              ? "Connect"
              : "Set up"}{" "}
          <ChevronRight size={14} />
        </Button>
      )}
      <Button
        variant="ghost"
        aria-label={"Remove " + name}
        className="max-sm:row-start-1 max-sm:col-start-2 h-9"
        onClick={() => choose(id)}
      >
        <X size={16} />
      </Button>
    </div>
  );
}

function Installs({
  plan,
  prepared,
  reviewing,
  review,
}: {
  reviewing: string;
  review: (target: string) => void;
  plan: Plan;
  prepared: ReturnType<typeof prepare>;
}) {
  const commands = setupCommands(plan, prepared);
  if (!commands.length) return null;
  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-medium">Review and install</h2>
      <Card flush className="divide-y divide-line overflow-hidden">
        {commands.map((stack, index) => {
          const { target, services } = prepared.targets[index];
          return (
            <PlanTarget
              key={stack.check}
              open={reviewing === target}
              show={(v) => review(v ? target : "")}
              profiles={services}
              provider={plan.hermesProvider ?? defaultProvider}
              starter={plan.starter && services.includes("ai")}
              split={target === "ssh" && commands.length > 1}
              stack={stack}
              remote={target === "ssh"}
              tools={prepared.selected
                .filter((t) => t.method.value === target)
                .map((t) => t.name)}
            />
          );
        })}
      </Card>
      <p className="text-t2 text-sm">
        Each Docker installation has its own dashboard and data. Connect
        providers separately to use them on this Mac.
      </p>
    </section>
  );
}

export function AgentSetup({
  step,
  model,
  routes,
  saveDefaults,
  go,
  items,
  plan,
  change,
  assist,
  tutorial,
  settings,
  editor,
  busy,
  error,
  finish,
}: {
  step: Exclude<AgentStep, "start">;
  model?: SetupModel;
  routes?: AI["routes"];
  saveDefaults: (id: string, chat: boolean, mail: boolean) => Promise<void>;
  go: (step: AgentStep) => void;
  items: IntegrationItem[];
  plan: Plan;
  change: (plan: Plan) => void;
  assist: () => void;
  tutorial: () => void;
  settings: () => void;
  editor: (
    id: string,
    navigate: (id: string) => void,
    saved: () => void,
  ) => ReactNode;
  busy: boolean;
  error: string;
  finish: () => void;
}) {
  const catalog = tools(items);
  const prepared = prepare(plan, catalog);
  const { selected, ai } = prepared;
  const chosen = effectiveChoices(plan);
  const selecting = step === "tools";
  const phone = usePhone();
  const [reviewing, review] = useState("");
  const [serverTools, setServerTools] = useState<string[]>();
  const [path, setPath] = useState<string[]>([]);
  const editing = path.at(-1);
  const [saved, setSaved] = useState("");
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    main.current?.scrollTo(0, 0);
    main.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [step]);
  const movable = selected.filter(
    (t) =>
      !t.configured &&
      t.methods.some((m) => m.value === "mac") &&
      ["setup", "mac", "ssh"].includes(t.method.value),
  );
  function choose(id: string, value?: string) {
    if (value === "ssh" && !plan.server) return setServerTools([id]);
    const next = chooseTool(plan, catalog, id, value);
    change(next);
    if (!selecting && !prepare(next, catalog).selected.length) go("tools");
  }
  function place(ids: string[], target: "mac" | "ssh", host = plan.host) {
    if (target === "ssh" && !host) return setServerTools(ids);
    const choices = { ...plan.choices };
    for (const id of ids) choices[id] = target;
    change({
      ...plan,
      choices,
      host,
      server: !!host,
      defaultServer:
        ids.length === 0 || ids.length > 1
          ? target === "ssh"
          : plan.defaultServer,
    });
    setServerTools(undefined);
  }
  function edit(id: string) {
    setSaved("");
    setPath((prev) => [...prev, id]);
  }
  const serverButton = (
    <Button
      size="md"
      onClick={() => setServerTools([])}
      className="h-9 min-w-0 max-w-full sm:max-w-52"
    >
      <Server size={16} className="shrink-0" />
      <span className="truncate">{plan.host || "Add Linux server"}</span>
    </Button>
  );
  const more = (
    <div className="flex flex-wrap gap-1 items-center max-sm:pb-3 min-w-0">
      {serverButton}
      <Machines welcome />
      <Button variant="ghost" size="md" onClick={tutorial}>
        <BookOpen size={16} />
        Setup tour
      </Button>
    </div>
  );
  const count = selected.length;
  return (
    <MotionConfig reducedMotion="user">
      <Tooltip.Provider>
        <main
          ref={main}
          aria-label="Logios setup"
          className="h-full overflow-y-auto scroll-pb-24 px-4 sm:px-6"
        >
          <div
            className={
              "mx-auto min-h-full flex flex-col " +
              (selecting ? "max-w-[1080px]" : "max-w-[820px]")
            }
          >
            <header className="flex flex-wrap items-center gap-2 py-4">
              {selecting ? (
                <Button size="md" variant="ghost" onClick={() => go("start")}>
                  <ArrowLeft size={16} />
                  Back
                </Button>
              ) : (
                <Button size="md" variant="ghost" onClick={() => go("tools")}>
                  <ArrowLeft size={16} /> Edit tools
                </Button>
              )}
              {selecting && (
                <span className="text-sm text-t2 truncate max-w-[40%] max-sm:hidden">
                  {plan.defaultServer
                    ? "New services on " + plan.host
                    : "New services on this Mac"}
                </span>
              )}
              {selecting && (
                <div className="ml-auto flex items-center gap-1">
                  <Button
                    size="md"
                    variant="ghost"
                    onClick={settings}
                    aria-label="Settings"
                  >
                    <Settings size={17} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="md"
                    disabled={busy}
                    onClick={finish}
                  >
                    Skip setup
                    <ArrowRight size={15} />
                  </Button>
                </div>
              )}
            </header>
            <motion.section
              key={step}
              initial="enter"
              animate="center"
              variants={page}
              custom={selecting ? -1 : 1}
              className="my-auto py-4 min-w-0"
            >
              {selecting ? (
                <Catalog
                  catalog={catalog}
                  chosen={chosen}
                  choose={(id, value) => {
                    const tool = catalog.find((t) => t.id === id);
                    choose(
                      id,
                      value && tool ? initialMethod(plan, tool) : undefined,
                    );
                  }}
                  assist={assist}
                  model={model}
                />
              ) : (
                <div className="grid grid-cols-1 gap-5">
                  <div className="flex items-center flex-wrap gap-3">
                    <h1
                      tabIndex={-1}
                      className="focus-visible:outline-none max-sm:w-full mr-auto text-2xl sm:text-3xl font-semibold tracking-tight"
                    >
                      Set up your tools
                    </h1>
                    {(plan.server || movable.length > 0) && serverButton}
                    {plan.server && (
                      <Button
                        variant="ghost"
                        aria-label="Remove server"
                        onClick={() => change(withoutServer(plan, catalog))}
                      >
                        <X size={16} />
                      </Button>
                    )}
                  </div>
                  {model && routes ? (
                    <SetupRun
                      key={JSON.stringify([plan, model.id])}
                      model={model}
                      routes={routes}
                      plan={plan}
                      catalog={catalog}
                      change={change}
                      assist={assist}
                      edit={edit}
                      saveDefaults={saveDefaults}
                    />
                  ) : (
                    <button
                      className="flex w-full p-3 items-center gap-3 text-left rounded-lg bg-card border border-line hover:bg-card-hover"
                      onClick={assist}
                    >
                      <Bot className="shrink-0" size={18} />
                      <span className="flex-1">
                        Set up with ChatGPT, Hermes or another model
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  )}
                  {movable.length > 1 && (
                    <div className="flex flex-wrap gap-2 items-center">
                      <span className="text-sm text-t2 mr-auto">
                        Install new tools together
                      </span>
                      <Button
                        size="md"
                        onClick={() =>
                          place(
                            movable.map((t) => t.id),
                            "mac",
                          )
                        }
                      >
                        <Laptop size={16} />
                        This Mac
                      </Button>
                      <Button
                        size="md"
                        onClick={() =>
                          place(
                            movable.map((t) => t.id),
                            "ssh",
                          )
                        }
                      >
                        <Server size={16} />
                        Linux server
                      </Button>
                    </div>
                  )}
                  <Card flush className="divide-y divide-line">
                    {selected.map((tool) => (
                      <ToolRow
                        key={tool.id}
                        tool={tool}
                        host={plan.host}
                        choose={choose}
                        edit={edit}
                        review={review}
                      />
                    ))}
                  </Card>
                  {chosen.email && (
                    <p
                      className={
                        chosen.email === "hermes" ? "text-warn" : "text-t2"
                      }
                    >
                      {chosen.email === "hermes"
                        ? "Logios handles sorting and drafts. Keep external mail tools disconnected."
                        : "Summaries and drafts share email text with the model you save in AI defaults."}
                    </p>
                  )}
                  {chosen.mail === "send" && (
                    <p className="text-t2">
                      Enable outgoing mail per inbox. Approve sending on your Mac or trusted iPhone.
                    </p>
                  )}
                  {chosen.speech === "existing" && (
                    <p className="text-t2">
                      After connecting, select Dashboard dictation service in
                      the Mac menu.
                    </p>
                  )}
                  {chosen.hermes === "ssh" && chosen.ollama !== "ssh" && (
                    <HermesProvider
                      value={plan.hermesProvider ?? defaultProvider}
                      change={(hermesProvider) => {
                        const next = { ...plan, hermesProvider };
                        change({
                          ...next,
                          starter: plan.starter && prepare(next, catalog).ai,
                        });
                      }}
                    />
                  )}
                  {ai && (
                    <label className="flex gap-3 items-start">
                      <input
                        type="checkbox"
                        className="accent-white mt-1"
                        checked={plan.starter}
                        onChange={(e) =>
                          change({ ...plan, starter: e.target.checked })
                        }
                      />
                      <span>
                        Download both Qwen starter models
                        <span className="block text-sm text-t2">
                          Ollama and Hermes install together. The optional
                          models take several GB.
                        </span>
                      </span>
                    </label>
                  )}
                  <Installs
                    plan={plan}
                    prepared={prepared}
                    reviewing={reviewing}
                    review={review}
                  />
                  {prepared.valid && (
                    <SetupBrief
                      key={JSON.stringify(plan)}
                      plan={plan}
                      prepared={prepared}
                    />
                  )}
                </div>
              )}
            </motion.section>
            {selecting && phone && more}
            <footer className="sticky bottom-0 border-t border-line bg-bg py-3 flex flex-wrap items-center gap-2">
              {error && (
                <p className="w-full text-warn" role="alert">
                  {error}
                </p>
              )}
              {selecting ? (
                <>
                  {!phone && more}
                  <div className="flex flex-1 items-center justify-between sm:justify-end gap-2">
                    <span
                      role="status"
                      className="text-sm text-t2 whitespace-nowrap"
                    >
                      {count ? count + " selected" : "Select tools"}
                    </span>
                    <Button
                      size="md"
                      variant="solid"
                      className="h-11 px-4"
                      disabled={!count || busy}
                      onClick={() => go("configure")}
                    >
                      {model ? "Review setup" : "Set up tools"}{" "}
                      <ArrowRight size={15} />
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <span className="text-t2 text-sm mr-auto">
                    Only saved changes take effect. Resume setup in Settings.
                  </span>
                  <Button
                    size="md"
                    variant="solid"
                    className="h-11 px-4"
                    disabled={busy}
                    onClick={finish}
                  >
                    Open dashboard <ArrowRight size={15} />
                  </Button>
                </>
              )}
            </footer>
          </div>
        </main>
        {serverTools && (
          <SetupServer
            saved={plan.host}
            close={() => setServerTools(undefined)}
            apply={(host) => place(serverTools, "ssh", host)}
            existing={() => {
              const next = withoutServer(plan, catalog);
              for (const id of serverTools) next.choices[id] = "existing";
              change(next);
              setServerTools(undefined);
            }}
          />
        )}
        {editing && (
          <Sheet
            open
            title={
              editing === "models" ||
              editing === "email" ||
              editing === "chatgpt"
                ? "AI defaults"
                : editing === "writing"
                  ? "Dictation & Typo Bouncer"
                  : (catalog.find((t) => t.id === editing)?.name ?? "Settings")
            }
            width={540}
            onOpenChange={(v) => {
              if (!v) setPath([]);
            }}
            footer={
              <Button
                size="md"
                className="w-full h-10"
                onClick={() => setPath((prev) => prev.slice(0, -1))}
              >
                <ArrowLeft size={15} />
                {path.length > 1 ? "Back" : "Back to setup"}
              </Button>
            }
          >
            <div key={editing} className="grid grid-cols-1 gap-4 p-4">
              {saved === editing && (
                <p role="status" className="text-ok flex items-center gap-2">
                  <Check size={16} />
                  Saved
                </p>
              )}
              {editor(editing, edit, () => setSaved(editing))}
              {aiTools.includes(editing) && (
                <details>
                  <summary className="text-t2 mb-2 cursor-pointer">
                    See an example
                  </summary>
                  <Example
                    id={editing}
                    speech={chosen.speech}
                    host={plan.host}
                  />
                </details>
              )}
            </div>
          </Sheet>
        )}
      </Tooltip.Provider>
    </MotionConfig>
  );
}
