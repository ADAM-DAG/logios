import { useState } from "react";
import { Check, FolderPlus, Folders, Pencil, Plus } from "lucide-react";
import { Button, Sheet } from "@/ui";
import { json } from "@/lib/api";
import type { Mailbox } from "@/app/MailboxSettings";

export type InboxGroup = { id: string; name: string; accounts: string[] };
export const groupKey = (g: InboxGroup) => "group:" + g.id;

type Props = {
  groups: InboxGroup[];
  boxes: Mailbox[];
  filter: string;
  select: (key: string) => void;
  saved: (groups: InboxGroup[], key: string) => void;
};

export function InboxGroups(props: Props) {
  const { groups, filter, select } = props;
  const [open, show] = useState(false);
  return (
    <>
      <div
        className={
          groups.length
            ? "flex min-w-0 items-center gap-1 order-last basis-full md:order-none md:basis-0 md:flex-1"
            : ""
        }
      >
        {!!groups.length && (
          <nav
            aria-label="Inbox groups"
            className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0"
          >
            {[
              { name: "All inboxes", key: "" },
              ...groups.map((g) => ({ name: g.name, key: groupKey(g) })),
            ].map(({ name, key }) => (
              <Button
                key={key}
                aria-pressed={key === filter}
                variant={key === filter ? "soft" : "ghost"}
                onClick={() => select(key)}
                className="shrink-0"
              >
                {key === filter && <Check size={13} />}
                <span className="truncate max-w-48" title={name}>
                  {name}
                </span>
              </Button>
            ))}
          </nav>
        )}
        <Button
          size="md"
          variant="ghost"
          className={groups.length ? "px-2" : "max-sm:px-2"}
          aria-label={groups.length ? "Manage groups" : "Create group"}
          title={groups.length ? "Manage groups" : "Create group"}
          onClick={() => show(true)}
        >
          {groups.length ? (
            <>
              <Folders size={16} />
              <span className="hidden xl:inline">Manage groups</span>
            </>
          ) : (
            <>
              <FolderPlus size={16} />
              <span className="hidden sm:inline">Create group</span>
            </>
          )}
        </Button>
      </div>
      {open && <Editor {...props} close={() => show(false)} />}
    </>
  );
}

const blank = (): InboxGroup => ({
  id: crypto.randomUUID().replaceAll("-", ""),
  name: "",
  accounts: [],
});

function Editor({
  groups,
  boxes,
  filter,
  saved,
  close,
}: Props & { close: () => void }) {
  // Hold a snapshot while editing so another window cannot silently overwrite a change.
  const [original] = useState(groups);
  const [edit, set] = useState<InboxGroup | undefined>(() =>
    original.length ? undefined : blank(),
  );
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const existing = original.some((g) => g.id === edit?.id);
  const duplicate = original.some(
    (g) =>
      g.id !== edit?.id &&
      g.name.toLowerCase() === edit?.name.trim().toLowerCase(),
  );
  async function save(group: InboxGroup, removing = false) {
    if (busy) return;
    if (
      removing &&
      !window.confirm(
        "Remove “" +
          group.name +
          "” from your groups? Your addresses and mail will stay connected.",
      )
    )
      return;
    const updated = removing
      ? original.filter((g) => g.id !== group.id)
      : existing
        ? original.map((g) => (g.id === group.id ? group : g))
        : [...original, group];
    wait(true);
    warn("");
    try {
      const result = await json<{ groups: InboxGroup[] }>("/api/mail/groups", {
        method: "POST",
        body: JSON.stringify({ previous: original, groups: updated }),
      });
      saved(
        result.groups,
        removing ? (filter === groupKey(group) ? "" : filter) : groupKey(group),
      );
      close();
    } catch (e) {
      warn((e as Error).message);
      wait(false);
    }
  }
  return (
    <Sheet
      open
      width={460}
      title={!edit ? "Inbox groups" : existing ? "Edit group" : "Create group"}
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
      footer={
        edit && (
          <div className="flex gap-2 items-center">
            {existing && (
              <Button disabled={busy} onClick={() => void save(edit, true)}>
                Remove group
              </Button>
            )}
            <div className="flex-1" />
            <Button disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button
              variant="solid"
              disabled={
                busy || duplicate || !edit.name.trim() || !edit.accounts.length
              }
              onClick={() => void save(edit)}
            >
              {busy ? "Saving…" : "Save group"}
            </Button>
          </div>
        )
      }
    >
      <div className="px-5 py-3 space-y-4 text-sm">
        {edit ? (
          <>
            <label className="block font-medium">
              Group name
              <input
                autoFocus
                maxLength={48}
                placeholder="e.g. Studio"
                className="block mt-2 w-full bg-bg border border-line rounded-lg px-3 py-2 text-base"
                value={edit.name}
                disabled={busy}
                onChange={(e) => set({ ...edit, name: e.target.value })}
              />
            </label>
            {duplicate && <p role="alert">That name is already in use.</p>}
            <fieldset disabled={busy}>
              <legend className="text-t2 mb-2">
                Addresses · {edit.accounts.length} selected
              </legend>
              {boxes.map((b) => (
                <label
                  key={b.id}
                  className="cursor-pointer flex items-center gap-3 border-b border-line py-3"
                >
                  <input
                    type="checkbox"
                    checked={edit.accounts.includes(b.id)}
                    onChange={(e) =>
                      set({
                        ...edit,
                        accounts: e.target.checked
                          ? [...edit.accounts, b.id]
                          : edit.accounts.filter((a) => a !== b.id),
                      })
                    }
                  />
                  <span className="min-w-0">
                    <span className="block truncate">{b.label}</span>
                    {b.label !== b.user && (
                      <span className="block text-t2 truncate">{b.user}</span>
                    )}
                  </span>
                </label>
              ))}
            </fieldset>
            <p className="text-t2">
              An address can belong to several groups. Your mail stays in its
              original inbox.
            </p>
            {error && <p role="alert">{error}</p>}
          </>
        ) : (
          <>
            {original.map((g) => (
              <button
                key={g.id}
                className="flex items-center gap-3 w-full text-left py-2 border-b border-line"
                onClick={() => set(g)}
              >
                <span className="flex-1 truncate">{g.name}</span>
                <span className="text-t2">
                  {g.accounts.length}{" "}
                  {g.accounts.length === 1 ? "address" : "addresses"}
                </span>
                <Pencil size={14} />
              </button>
            ))}
            <Button size="md" onClick={() => set(blank())}>
              <Plus size={14} />
              Create group
            </Button>
          </>
        )}
      </div>
    </Sheet>
  );
}
