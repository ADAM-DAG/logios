import { useState } from "react";
import { Button } from "@/ui";

const version = "logios-plugin-v1";
type Values = Record<string, string>;

// Templates describe a card. The owner supplies every network destination and
// credential separately, even when reusing one of their own cards.
function parse(text: string): Values | null {
  try {
    const data = JSON.parse(text);
    if (
      !data ||
      data.format !== version ||
      Object.keys(data).some(
        (key) =>
          !["format", "name", "mode", "auth", "fields"].includes(key) ||
          typeof data[key] !== "string",
      )
    )
      return null;
    const { name, mode, auth, fields } = data;
    if (
      !name?.trim() ||
      [...name].length > 60 ||
      /[\u0000-\u001f\u007f]/u.test(name)
    )
      return null;
    if (mode === "link")
      return auth == null && fields == null ? { name, mode } : null;
    if (!["none", "bearer", "api-key", "token"].includes(auth)) return null;
    if (mode === "health" && fields == null) return { name, mode, auth };
    if (mode !== "json" || !fields) return null;
    const lines = fields.split("\n");
    if (
      lines.length > 6 ||
      lines.some(
        (line: string) =>
          new TextEncoder().encode(line).length > 220 ||
          line.trim().startsWith("=") ||
          !/^[^=\u0000-\u001f]{1,48}=\s*[\p{L}\p{M}\p{N}_-]+(?:\.[\p{L}\p{M}\p{N}_-]+){0,7}\s*$/u.test(
            line,
          ),
      )
    )
      return null;
    return { name, mode, auth, fields };
  } catch {
    return null;
  }
}

export function PluginTemplate({
  saved,
  load,
  expanded,
}: {
  expanded?: boolean;
  saved?: Values;
  load: (values: Values) => void;
}) {
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const { name, mode, auth, fields } = saved ?? {};
  return (
    <details className="text-sm text-t2" open={expanded}>
      <summary className="cursor-pointer text-t1">
        {saved ? "Share plugin template" : "Import plugin template"}
      </summary>
      <p className="mt-2">
        {saved
          ? "Copy the saved layout. Check names and field paths before sharing. Addresses and credentials stay here."
          : "Build a plugin below or paste a Logios template. Loading it clears the form. Enter your own trusted address and review the fields before saving."}
      </p>
      <textarea
        aria-label="Plugin JSON"
        className="mt-2 w-full bg-bg border border-line rounded-md p-3 font-mono text-sm"
        rows={5}
        spellCheck={false}
        maxLength={16384}
        readOnly={!!saved}
        value={
          saved
            ? JSON.stringify(
                { format: version, name, mode, auth, fields },
                null,
                2,
              )
            : text
        }
        onFocus={(event) => saved && event.target.select()}
        onChange={(event) => {
          setText(event.target.value);
          setNotice("");
        }}
      />
      {!saved && (
        <Button
          type="button"
          disabled={!text.trim()}
          onClick={() => {
            const values = parse(text);
            if (!values) {
              setNotice(
                "Invalid template. Only the name, type, authentication method and field mapping are allowed.",
              );
              return;
            }
            load(values);
            setNotice("Loaded for review. Enter your service address below.");
          }}
        >
          Load template
        </Button>
      )}
      {notice && (
        <p role="status" className="mt-2">
          {notice}
        </p>
      )}
    </details>
  );
}
