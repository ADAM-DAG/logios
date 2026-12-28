import { useState } from "react";
import { addresses, type MailFile } from "./MailContent";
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
