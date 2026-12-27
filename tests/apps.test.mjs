import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

Object.assign(process.env, {
  LOGIOS_HOME: mkdtempSync(join(tmpdir(), "logios-apps-")),
  LOGIOS_SERVICES: "gitea,kuma,restic,vikunja,homeassistant",
  LOGIOS_GITEA_PORT: "28787",
  LOGIOS_KUMA_PORT: "28788",
  LOGIOS_VIKUNJA_PORT: "28789",
  LOGIOS_HOMEASSISTANT_PORT: "28790",
});
const { apps, installedApps, endpoint } = await import("../server/apps.mjs");
const { validate, inspect } = await import("../server/plugins.mjs");
const { save } = await import("../server/state.mjs");

test("Only selected apps on approved ports can use internal addresses", () => {
  assert.deepEqual(
    installedApps({ LOGIOS_SERVICES: "gitea,custom", LOGIOS_GITEA_PORT: "22" }),
    {},
  );
  const local = validate("kuma", { url: apps.kuma.url + "/status/home" });
  assert.equal(local.slug, "home");
  assert.equal(endpoint(apps, "kuma", local), "http://kuma:3001");
  assert.throws(() => endpoint({}, "kuma", local));
  assert.throws(() => endpoint(apps, "gitea", local));
  assert.throws(() =>
    validate("kuma", { url: apps.gitea.url + "/status/home" }),
  );
  const remote = validate("kuma", {
    url: "https://kuma.example.org/status/home",
  });
  assert.equal(endpoint(apps, "kuma", remote), "https://kuma.example.org");
  assert.throws(() =>
    validate("kuma", { url: apps.kuma.url + "/status/home", localApp: "yes" }),
  );
});

test("Gitea uses service DNS for the request and a separate browser host for links", async (t) => {
  const settings = validate("gitea", {
    url: apps.gitea.url,
    repo: "test/demo",
    secret: "synthetic-marker",
  });
  const request = t.mock.method(globalThis, "fetch", async () =>
    Response.json([{ number: 7, title: "Example" }]),
  );
  const result = await inspect("gitea", settings, true);
  assert.equal(result.launchUrl, apps.gitea.url);
  const [url, init] = request.mock.calls[0].arguments;
  assert.match(
    url,
    /^http:\/\/gitea:3000\/api\/v1\/repos\/test\/demo\/pulls\?/,
  );
  assert.equal(init.redirect, "error");
  assert.equal(init.headers.Authorization, "token synthetic-marker");
  assert.equal(
    result.panel.rows[0].href,
    "http://gitea-28787.localhost:28787/test/demo/pulls/7",
  );
  assert.doesNotMatch(JSON.stringify(result), /synthetic-marker/);
});

test("Stopped local apps do not trigger probes or outage alerts", async (t) => {
  const request = t.mock.method(globalThis, "fetch", () => {
    throw Error();
  });
  const entry = apps.kuma;
  delete apps.kuma;
  t.after(() => {
    apps.kuma = entry;
  });
  const disabled = await inspect("kuma", {
    localApp: true,
    url: entry.url,
    slug: "home",
  });
  assert.equal(disabled.status, "unknown");
  assert.equal(disabled.paused, true);
  assert.equal(request.mock.callCount(), 0);
});

test("Legacy dashboard and full stack backups stay distinct from external Restic reports", async () => {
  const latest = Date.now();
  save("dashboard-backup", { latest });
  const result = await inspect("restic");
  assert.equal(result.installed.latest, latest);
  assert.equal(result.installed.volumes, undefined);
  assert.equal(result.status, "unknown");
  save("stack-backup", { latest: latest + 1, volumes: 11 });
  const stack = await inspect("restic");
  assert.equal(stack.installed.latest, latest + 1);
  assert.equal(stack.installed.volumes, 11);
  assert.equal(stack.status, "unknown");
});
