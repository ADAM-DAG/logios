import { save } from "./state.mjs";

const latest = Number(process.argv[2]);
if (!Number.isSafeInteger(latest) || latest < 1 || latest > Date.now() + 300000)
  throw Error("Invalid snapshot time");
save("dashboard-backup", { latest });
