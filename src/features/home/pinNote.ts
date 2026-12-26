export async function pinNote(text: string) {
  const html = text
    .trim()
    .split(/\r?\n/)
    .map(
      (line) =>
        "<p>" +
        line
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;") +
        "</p>",
    )
    .join("");
  const r = await fetch("/api/widgets/" + crypto.randomUUID(), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: text.trim().slice(0, 40),
      html,
      size: text.length > 130 ? "large" : "medium",
    }),
  });
  if (!r.ok) throw Error();
  window.dispatchEvent(new Event("widgets-changed"));
}
