import { managed, services } from "./plugins.mjs";
const list = await services();
const managedOnly = process.argv.includes("--managed-only");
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
