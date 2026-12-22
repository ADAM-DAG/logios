import { services } from "./plugins.mjs";
const list = await services();
for (const item of list)
  console.log(
    item.name,
    item.status === "unknown" ? "not configured" : item.status,
  );
process.exitCode = list.some((x) => x.status === "down") ? 1 : 0;
