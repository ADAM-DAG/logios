import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  tools,
  prepare,
  instructions,
  emptyPlan,
} from "../src/app/agentPlan.ts";

const forms = JSON.parse(
  readFileSync(new URL("../server/catalog.json", import.meta.url)),
);
const catalog = tools([
  ...Object.entries(forms).map(([id, form]) => ({ id, form, name: form.name })),
  ...["hermes", "ollama", "compatible", "n8n", "speech", "mail"].map((id) => ({
    id,
    name: id,
  })),
  { id: "custom-example", name: "Private saved card", detail: "Account name" },
]);
const prompt = (values) => {
  const plan = { ...emptyPlan, ...values };
  return instructions(plan, prepare(plan, catalog), "55555");
};

test("Plan only installable profiles and deduplicate the AI stack per machine", () => {
  const choices = Object.fromEntries(catalog.map((t) => [t.id, "ssh"]));
  const result = prompt({ choices, host: "home-server", starter: true });
  const commands = result
    .split("\n")
    .filter((line) => line.startsWith("python3 logios.py agent plan"));
  assert.equal(commands.length, 1);
  assert.match(
    commands[0],
    /--ssh home-server --services .* --starter-models$/,
  );
  assert.deepEqual(
    commands[0].split("--services ")[1].split(" ")[0].split(",").sort(),
    [
      "ai",
      "automation",
      "gitea",
      "homeassistant",
      "kuma",
      "restic",
      "vikunja",
      "voice",
    ],
  );
  assert.doesNotMatch(
    result,
    /Private saved card|Account name|GitHub|Enkrio|Proxmox VE/,
  );
});

test("Never silently change hosts or include deselected answers", () => {
  const choices = { kuma: "ssh", gitea: "mac" };
  for (const host of [
    "",
    "-o",
    "ssh://example.org",
    "user:password@server",
    "server name",
  ])
    assert.equal(prompt({ choices, host }), "");
  assert.equal(prompt({ choices: {} }), "");
  const existing = prompt({
    choices: {
      github: "existing",
      mail: "read",
      writing: "apple",
      speech: "local",
    },
    host: "old-host",
    starter: true,
  });
  assert.match(existing, /Apple Intelligence/);
  assert.match(existing, /Read-only inbox/);
  assert.match(existing, /Whisper/);
  assert.doesNotMatch(existing, /old-host|--ssh|agent plan|--starter-models/);
});
