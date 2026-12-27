import { useState, useRef, useEffect } from "react";
import { EditorContent, useEditor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Heading2,
  Link2,
  List,
  ListOrdered,
  Quote,
  RemoveFormatting,
  X,
  Paperclip,
  FileText,
} from "lucide-react";
import { Button, IconButton } from "@/ui";
import { fileSize, addresses, type MailFile } from "./MailContent";
import type { Draft } from "./MailDesk";

export function recipientsOK(d: Draft) {
  const all = [...addresses(d.to), ...addresses(d.cc), ...addresses(d.bcc)];
  return (
    all.length > 0 &&
    all.length <= 50 &&
    all.every((s) => /^[^@\s<>]+@[^@\s<>]+$/.test(s)) &&
    new Set(all.map((s) => s.toLowerCase())).size === all.length
  );
}
export async function upload(f: MailFile) {
  if (!f.upload) return f;
  const reader = new FileReader();
  const data = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () =>
      reject(Error("Couldn’t read " + f.name + ". Select the file again."));
    reader.readAsDataURL(f.upload!);
  });
  return { name: f.name, data };
}
export function Recipients({
  d,
  edit,
  disabled,
}: {
  d: Draft;
  edit: (d: Draft) => void;
  disabled: boolean;
}) {
  const [cc, showCc] = useState(!!d.cc);
  const [bcc, showBcc] = useState(!!d.bcc);
  function field(name: "To" | "Cc" | "Bcc") {
    const key = name.toLowerCase() as "to" | "cc" | "bcc";
    return (
      <div className="flex items-center gap-2 min-h-11 border-b border-line">
        <span className="text-sm text-t2 w-11">{name}</span>
        <textarea
          aria-label={name}
          rows={1}
          className="min-w-0 flex-1 py-2.5 resize-none outline-none [field-sizing:content] max-h-32 text-base"
          disabled={disabled}
          placeholder={key === "to" ? "Email addresses, comma separated" : ""}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="none"
          inputMode="email"
          value={d[key] ?? ""}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (d[key]?.trim())
                edit({ ...d, [key]: addresses(d[key]).join(", ") + ", " });
            }
          }}
          onChange={(e) =>
            edit({ ...d, [key]: e.target.value.replace(/[\n;]+/g, ", ") })
          }
        />
        {key === "to" && (
          <>
            {!cc && (
              <button
                type="button"
                className="text-sm text-t2 hover:text-t1 p-1"
                onClick={() => showCc(true)}
              >
                Cc
              </button>
            )}
            {!bcc && (
              <button
                type="button"
                className="text-sm text-t2 hover:text-t1 p-1"
                onClick={() => showBcc(true)}
              >
                Bcc
              </button>
            )}
          </>
        )}
      </div>
    );
  }
  return (
    <div>
      {field("To")}
      {cc && field("Cc")}
      {bcc && field("Bcc")}
    </div>
  );
}
function paragraphs(text: string): JSONContent {
  return {
    type: "doc",
    content: text.split(/\r?\n/).map((line) => ({
      type: "paragraph",
      content: line ? [{ type: "text", text: line }] : [],
    })),
  };
}
export function MailEditor({
  d,
  edit,
  busy,
  warn,
}: {
  d: Draft;
  edit: (patch: Partial<Draft>) => void;
  busy: boolean;
  warn: (s: string) => void;
}) {
  const [link, setLink] = useState<string>();
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const files = d.files ?? [];
  const total = files.reduce((n, f) => n + f.size, 0);
  function add(list: FileList) {
    const incoming = Array.from(list);
    if (!incoming.length || busy) return;
    if (
      files.length + incoming.length > 20 ||
      total + incoming.reduce((n, f) => n + f.size, 0) > 18 * 1024 * 1024
    ) {
      warn("Attach up to 20 files totaling 18 MB.");
      return;
    }
    warn("");
    edit({
      files: [
        ...files,
        ...incoming.map((upload) => ({
          upload,
          name: upload.name,
          size: upload.size,
        })),
      ],
    });
  }
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        horizontalRule: false,
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: false, linkOnPaste: false },
      }),
    ],
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-label": "Message",
        "aria-multiline": "true",
      },
    },
    content: d.doc ?? paragraphs(d.text),
    injectCSS: false,
    shouldRerenderOnTransaction: true,
    onUpdate: ({ editor }) =>
      edit({ doc: editor.getJSON(), text: editor.getText() }),
  });
  useEffect(() => {
    editor?.setEditable(!busy, false);
  }, [busy, editor]);
  if (!editor) return null;
  const controls = [
    ["Bold", Bold, "bold", () => editor.chain().focus().toggleBold().run()],
    [
      "Italic",
      Italic,
      "italic",
      () => editor.chain().focus().toggleItalic().run(),
    ],
    [
      "Underline",
      Underline,
      "underline",
      () => editor.chain().focus().toggleUnderline().run(),
    ],
    [
      "Strikethrough",
      Strikethrough,
      "strike",
      () => editor.chain().focus().toggleStrike().run(),
    ],
    [
      "Heading",
      Heading2,
      "heading",
      () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    ],
    [
      "Bulleted list",
      List,
      "bulletList",
      () => editor.chain().focus().toggleBulletList().run(),
    ],
    [
      "Numbered list",
      ListOrdered,
      "orderedList",
      () => editor.chain().focus().toggleOrderedList().run(),
    ],
    [
      "Quote",
      Quote,
      "blockquote",
      () => editor.chain().focus().toggleBlockquote().run(),
    ],
    [
      "Insert link",
      Link2,
      "link",
      () => setLink(editor.getAttributes("link").href ?? ""),
    ],
    [
      "Clear formatting",
      RemoveFormatting,
      "",
      () => editor.chain().focus().unsetAllMarks().clearNodes().run(),
    ],
  ] as const;
  function apply() {
    try {
      const url = new URL(link!.trim());
      if (
        !["https:", "http:"].includes(url.protocol) ||
        url.username ||
        url.password
      )
        throw Error();
      const chain = editor.chain().focus().extendMarkRange("link");
      if (editor.state.selection.empty && !editor.isActive("link"))
        chain
          .insertContent({
            type: "text",
            text: url.href,
            marks: [{ type: "link", attrs: { href: url.href } }],
          })
          .run();
      else chain.setLink({ href: url.href }).run();
      setLink(undefined);
      warn("");
    } catch {
      warn("Enter a full link starting with https:// or http://.");
    }
  }
  return (
    <div
      className={over ? "rounded-lg ring-1 ring-t2 bg-fill" : ""}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setOver(false);
      }}
      onDropCapture={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          add(e.dataTransfer.files);
        }
      }}
      onPasteCapture={(e) => {
        if (e.clipboardData.files.length) {
          e.preventDefault();
          e.stopPropagation();
          add(e.clipboardData.files);
        }
      }}
    >
      <div
        className="flex flex-wrap gap-0.5 items-center border-b border-line py-2"
        role="toolbar"
        aria-label="Format message"
      >
        {controls.map(([label, Icon, mark, run]) => (
          <IconButton
            key={label}
            label={label}
            active={!!mark && editor.isActive(mark)}
            disabled={busy}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => run()}
          >
            <Icon size={16} />
          </IconButton>
        ))}
      </div>
      {link !== undefined && (
        <div className="flex flex-wrap items-center gap-2 my-2">
          <input
            autoFocus
            aria-label="Link address"
            className="border border-line rounded-lg bg-bg px-2 py-1 min-w-0 flex-1"
            placeholder="https://"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                apply();
              }
            }}
          />
          <Button onClick={apply}>Apply</Button>
          {editor.isActive("link") && (
            <Button
              onClick={() => {
                editor
                  .chain()
                  .focus()
                  .extendMarkRange("link")
                  .unsetLink()
                  .run();
                setLink(undefined);
              }}
            >
              Remove
            </Button>
          )}
          <IconButton label="Cancel link" onClick={() => setLink(undefined)}>
            <X size={15} />
          </IconButton>
        </div>
      )}
      <EditorContent editor={editor} className="mail-text pt-4" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {files.map((file, i) => (
          <div
            key={i}
            className="flex items-center gap-2 min-w-0 border border-line rounded-lg bg-card py-1.5 pl-3 pr-1"
          >
            <FileText size={16} />
            <div className="min-w-0 flex-1">
              <span className="block truncate" title={file.name}>
                {file.name}
              </span>
              <span className="text-xs text-t2">{fileSize(file.size)}</span>
            </div>
            <IconButton
              label={"Remove " + file.name}
              disabled={busy}
              onClick={() => {
                edit({ files: files.filter((_, idx) => idx !== i) });
                warn("");
              }}
            >
              <X size={15} />
            </IconButton>
          </div>
        ))}
      </div>
      <div className="flex items-center gap-3 mt-4">
        <input
          className="hidden"
          type="file"
          multiple
          ref={picker}
          onChange={(e) => {
            if (e.target.files) add(e.target.files);
            e.target.value = "";
          }}
        />
        <Button disabled={busy} onClick={() => picker.current?.click()}>
          <Paperclip size={15} />
          Attach files
        </Button>
        <span className="text-t2 text-xs">
          {total
            ? fileSize(total) + " of 18 MB"
            : "Drop files here · 18 MB total"}
        </span>
      </div>
    </div>
  );
}
