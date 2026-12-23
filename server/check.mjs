import { managed, services } from "./plugins.mjs";
import { modelOptions } from "./models.mjs";
const list = await services();
const managedOnly = process.argv.includes("--managed-only");
if (managedOnly) {
  const ai = modelOptions(list);
  console.log("Chat", ai.chatStatus);
  if (ai.needsStarter) console.log("Hermes starter absent");
  if (
    list.some(
      (item) =>
        item.id === "ollama" && item.status === "up" && !item.models?.length,
    )
  )
    console.log("Ollama empty");
  if (list.some((item) => item.needsKey)) console.log("n8n key absent");
}
for (const item of list) {
  if (item.shortcut) continue;
  const partial =
    item.partial ||
    (item.status === "up" && item.mailboxes?.some((box) => !box.online));
  console.log(
    item.id.startsWith("custom-") ? item.id : item.name,
    item.status === "unknown"
      ? "not configured"
      : partial
        ? "partial"
        : item.status,
  );
}
// The installer waits for the selected Docker services. Always report every
// connection so the owner can fix external providers after opening the board.
process.exitCode = list.some(
  (item) =>
    item.status === "down" && (!managedOnly || Object.hasOwn(managed, item.id)),
)
  ? 1
  : 0;
