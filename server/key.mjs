import { key, randomKey, save, state } from "./state.mjs";
if (process.argv[2] === "rotate") {
  save("setup-ticket", null);
  save("web-push.json", null);
  save("owner", randomKey());
}
const value = key();
if (["key", "rotate", undefined].includes(process.argv[2])) console.log(value);
if (process.argv[2] === "trust") {
  const id = process.argv[3];
  if (!/^[a-f0-9]{16}$/.test(id) || !state.phones?.[id])
    throw Error("Phone not registered");
  save("trusted", id);
}
if (process.argv[2] === "revoke") save("trusted", null);

if (process.argv[2] === "ticket") {
  const token = randomKey();
  save("setup-ticket", { token, until: Date.now() + 60000 });
  console.log(token);
}
