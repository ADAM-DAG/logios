// Exercise the real consent UI, signed identity verification, refresh and SSE
// without contacting OpenAI or using anyone's ChatGPT subscription.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { fixtureBoard } from "./fixtures/rust-board.mjs";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const encoded = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const client = "oaiapp_fixture";
let flow,
  grant = "ok",
  calls = [],
  refreshes = 0,
  revocations = 0;
const requests = [];
const mock = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const form = new URLSearchParams(raw);
  requests.push(req.url);
  const reply = (value) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(value));
  };
  switch (req.url) {
    case "/plan/api/accounts/oauth/token": {
      assert.equal(form.get("client_id"), client);
      assert.equal(form.get("resource"), "https://api.openai.com/v1");
      if (form.get("grant_type") === "refresh_token") {
        assert.equal(form.get("refresh_token"), "fixture-renew");
        refreshes++;
        return reply({
          token_type: "Bearer",
          access_token: "fixture-new",
          refresh_token: "fixture-rotated",
          expires_in: 3600,
        });
      }
      assert.equal(form.get("redirect_uri"), flow.get("redirect_uri"));
      assert.equal(
        createHash("sha256")
          .update(form.get("code_verifier"))
          .digest("base64url"),
        flow.get("code_challenge"),
      );
      const claims = {
        iss: "https://auth.openai.com",
        aud: client,
        sub: "fixture",
        email: "alex@example.test",
        exp: Math.floor(Date.now() / 1000) + 3600,
        nonce: grant === "nonce" ? "wrong" : flow.get("nonce"),
      };
      const jwt =
        encoded({ alg: "RS256", kid: "test" }) + "." + encoded(claims);
      return reply({
        access_token: "fixture-access",
        refresh_token: "fixture-renew",
        expires_in: 30,
        token_type: "Bearer",
        scope:
          grant === "declined" ? "openid profile email" : flow.get("scope"),
        id_token:
          jwt +
          "." +
          sign("sha256", Buffer.from(jwt), privateKey).toString("base64url"),
      });
    }
    case "/plan/.well-known/jwks.json":
      return reply({
        keys: [{ kid: "test", ...publicKey.export({ format: "jwk" }) }],
      });
    case "/https://hermes.test/v1/models":
      return reply({ data: [{ id: "my-agent" }] });
    case "/https://hermes.test/v1/chat/completions":
      assert(!req.headers.authorization);
      assert(req.headers["x-hermes-session-id"]);
      return reply({ choices: [{ message: { content: "LOGIOS" } }] });
    case "/plan/models":
      assert.equal(req.headers.authorization, "Bearer fixture-access");
      return reply({
        models: [
          { visibility: "list", slug: "example", display_name: "Example" },
          { visibility: "hide", slug: "hidden" },
        ],
      });
    case "/plan/responses": {
      assert.equal(req.headers.authorization, "Bearer fixture-new");
      const b = JSON.parse(raw);
      assert.equal(b.store, false);
      assert.equal(b.stream, true);
      assert.equal(b.model, "example");
      const setup = b.input[0].content[0].text.includes(
        "Suggest a Logios setup",
      );
      calls.push(b.input[0].content);
      res.setHeader("Content-Type", "text/event-stream");
      for (const event of [
        {
          type: "response.output_text.delta",
          delta: setup ? '["inbox"' : "LOG",
        },
        { type: "response.output_text.delta", delta: setup ? "]" : "IOS" },
        { type: "response.completed", response: { status: "completed" } },
      ]) {
        res.write(
          "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n",
        );
      }
      return res.end();
    }
    case "/plan/api/accounts/oauth/revoke":
      assert.equal(form.get("token"), "fixture-rotated");
      revocations++;
      res.end();
      return;
    default:
      res.writeHead(404);
      res.end();
  }
}).listen(0, "127.0.0.1");
await once(mock, "listening");
const port = createServer().listen(0, "127.0.0.1");
await once(port, "listening");
const env = {
  PATH: process.env.PATH,
  PORT: String(port.address().port),
  LOGIOS_TEST_FIXTURES: String(mock.address().port),
  LOGIOS_HOME: mkdtempSync(join(tmpdir(), "plan-test-")),
};
const base = "http://127.0.0.1:" + env.PORT;
port.close();
const browser = await chromium.launch(
  process.platform === "darwin" ? { channel: "chrome" } : {},
);
const session = process.argv.includes("--server");
if (session) env.LOGIOS_PLAN_PORT = env.PORT;
const mailbox = { host: "127.0.0.1", user: "user@example.invalid" };
const account = createHash("sha256").update(JSON.stringify([mailbox.host, mailbox.user]))
  .digest("hex").slice(0, 20);
writeFileSync(join(env.LOGIOS_HOME, "settings.json"), JSON.stringify({
  plugins: {}, accounts: [mailbox], drafts: { demo: { account } },
  access: { read: "allow", draft: "allow", ["account-" + account]: "allow" },
}), { mode: 0o600 });
let child = fixtureBoard(env);
try {
  for (let n = 0; n < 80; n++) {
    if (await fetch(base + "/api/health").catch(() => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  const key = execFileSync(process.env.LOGIOS_RUST_BINARY, ["key"], {
    env,
    encoding: "utf8",
  }).trim();
  const page = await browser.newPage({
    viewport: { width: 1100, height: 800 },
  });
  page.setDefaultTimeout(7500);
  const api = async (path, data, method = data ? "POST" : "GET") =>
    page.request.fetch(base + "/api/" + path, { method, data });
  assert.equal((await api("chatgpt/start", {})).status(), 401);
  assert.ok((await api("login", { key })).ok());
  const callback = (args) =>
    fetch(flow.get("redirect_uri") + "?" + new URLSearchParams(args));
  const models = async () => (await api("chat/models")).json();
  await page.goto(base + "/#services/models");
  const panel = page.locator("#setting-models");
  const button = (name) => panel.getByRole("button", { name, exact: true });
  await button("Connect ChatGPT plan").waitFor();
  if (session) {
    await panel.getByText(/keeps sign-in tokens in memory/).waitFor();
    assert.equal((await models()).plan.sessionOnly, true);
    if (process.env.TUTORIAL_SHOTS)
      await page.screenshot({
        path: join(process.env.TUTORIAL_SHOTS, "server-consent.png"),
      });
  }
  assert.deepEqual(requests, []);
  for (grant of ["denied", "declined", "nonce"]) {
    flow = new URL((await (await api("chatgpt/start", {})).json()).url)
      .searchParams;
    assert.equal((await callback({ state: "wrong" })).status, 400);
    await callback({
      state: flow.get("state"),
      client_id: client,
      ...(grant === "denied"
        ? { error: "access_denied" }
        : { code: "fixture" }),
    });
    assert.equal((await models()).plan.connected, false);
    assert(!requests.includes("/plan/models"));
  }
  grant = "ok";
  await button("Connect ChatGPT plan").click();
  const link = panel.getByRole("link", { name: "Continue with ChatGPT" });
  const url = new URL(await link.getAttribute("href"));
  assert.equal(url.origin, "https://auth.openai.com");
  flow = url.searchParams;
  assert.equal(flow.get("client_id"), "dynamic_agent_client");
  assert.equal(flow.get("agent_name_hint"), "Logios");
  assert.equal(flow.get("code_challenge_method"), "S256");
  const args = { state: flow.get("state"), code: "fixture", client_id: client };
  assert.match(await (await callback(args)).text(), /ChatGPT connected/);
  assert.equal((await callback(args)).status, 404);
  await button("Disconnect").waitFor();
  const catalog = await models();
  assert.equal(catalog.models.length, 1);
  assert.equal(catalog.routes.chat, "off");
  assert.equal(catalog.routes.mail, "off");
  assert.equal(catalog.routes.vision, "off");
  assert(!JSON.stringify(catalog).includes("fixture-access"));
  const credentialPath = join(env.LOGIOS_HOME, "chatgpt.json");
  const checkSession = () => {
    assert(!existsSync(credentialPath));
    const registration = JSON.parse(
      readFileSync(join(env.LOGIOS_HOME, "chatgpt-registration.json"), "utf8"),
    );
    assert.deepEqual(registration, {
      host: flow.get("ext_agent_host_id"),
      client,
      subject: "fixture",
    });
  };
  if (session) checkSession();
  else {
    assert.equal(statSync(credentialPath).mode & 0o777, 0o600);
    const saved = readFileSync(credentialPath, "utf8");
    assert(JSON.parse(saved).profileSecretsV1);
    assert.doesNotMatch(saved, /fixture-access|fixture-refresh/);
  }
  const choice = catalog.models[0].id;
  assert(
    (await api("services/hermes", { url: "https://hermes.test" }, "PUT")).ok(),
  );
  await page.reload();
  const welcome = button("Got it");
  if (await welcome.isVisible()) await welcome.click();
  const select = (name) => panel.getByLabel(name, { exact: true });
  await select("Mail summaries and drafts").selectOption(choice);
  assert.equal(await select("Chat").inputValue(), "off");
  assert.equal(await select("Home widgets").inputValue(), "off");
  await select("Chat").selectOption("hermes");
  await button("Save AI defaults").click();
  await panel.getByText("AI defaults saved").waitFor();
  assert.equal(calls.length, 0);
  for (const width of [1100, 390]) {
    await page.setViewportSize({ width, height: 840 });
    await panel.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    assert(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
    if (process.env.TUTORIAL_SHOTS)
      await page.screenshot({
        path: join(process.env.TUTORIAL_SHOTS, "plan-" + width + ".png"),
      });
  }
  assert((await api("models/test", { id: "hermes" })).ok());
  assert.equal(calls.length, 0);
  assert.ok((await api("mail/drafts/demo/write", { current: "Sample" })).ok());
  assert.equal(calls.length, 1);
  assert.equal(refreshes, 1);
  assert(!(await api("models/test", { id: choice })).ok());
  const routes = { chat: choice, widgets: "off", mail: "off", vision: choice };
  assert((await api("models", routes, "PUT")).ok());
  assert(!(await api("mail/drafts/demo/write", { current: "Sample" })).ok());
  assert((await api("models/test", { id: choice })).ok());
  const response = await api("chat", {
    text: "Hello",
    images: ["data:image/png;base64,QQ=="],
    id: "photo",
  });
  assert.match(await response.text(), /LOGIOS/);
  assert.equal(calls[2][1].type, "input_image");
  assert.equal(refreshes, 1);
  assert(
    !readFileSync(join(env.LOGIOS_HOME, "settings.json"), "utf8").includes(
      "fixture-new",
    ),
  );
  await api("widgets/ask", { text: "local only", id: "disabled" });
  assert.match(await (await api("chat/runs/disabled")).text(), /"failed":true/);
  assert.equal(calls.length, 3);
  assert(
    (
      await api("models", { ...routes, chat: "hermes", widgets: choice }, "PUT")
    ).ok(),
  );
  await api("widgets/ask", { text: "example", id: "enabled" });
  assert.match(
    await (await api("chat/runs/enabled")).text(),
    /Widget saved to Home/,
  );
  assert.equal(calls.length, 4);
  if (session) {
    checkSession();
    await (await api("models", routes, "PUT")).text();
    const exit = once(child, "exit");
    child.kill();
    await exit;
    child = fixtureBoard(env);
    for (let n = 0; n < 80; n++) {
      if (await fetch(base + "/api/health").catch(() => false)) break;
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    const clean = await models();
    assert.equal(clean.plan.connected, false);
    assert.equal(clean.routes.chat, "off");
    assert.equal(clean.routes.vision, "off");
    assert(!clean.models.some((m) => m.id.startsWith("chatgpt:")));
    const again = new URL((await (await api("chatgpt/start", {})).json()).url)
      .searchParams;
    assert.equal(again.get("client_id"), client);
    assert.equal(again.get("ext_agent_host_id"), flow.get("ext_agent_host_id"));
    checkSession();
    console.log("Server token isolation, refresh, request and restart passed");
  } else {
    const proposal = await api("models/setup", {
      id: choice,
      goal: "Add an inbox",
    });
    assert.deepEqual(await proposal.json(), { features: ["inbox"] });
    assert.equal(calls.length, 5);
    assert.doesNotMatch(
      JSON.stringify(calls.at(-1)),
      /alex@|hermes.test|fixture-access/,
    );
    assert.equal((await models()).routes.chat, "hermes");
    await page.reload();
    page.once("dialog", (dialog) => dialog.accept());
    await button("Disconnect").click();
    await button("Connect ChatGPT plan").waitFor();
    assert.equal(revocations, 1);
    const after = await models();
    assert.equal(after.plan.connected, false);
    assert.equal(after.models.length, 1);
    assert.equal(after.routes.chat, "hermes");
    assert.equal(after.routes.widgets, "off");
    assert.equal(after.routes.vision, "off");
    assert(
      !readFileSync(join(env.LOGIOS_HOME, "chatgpt.json"), "utf8").includes(
        "fixture-rotated",
      ),
    );
    const reauth = new URL((await (await api("chatgpt/start", {})).json()).url)
      .searchParams;
    assert.equal(reauth.get("client_id"), client);
    assert.equal(
      reauth.get("ext_agent_host_id"),
      flow.get("ext_agent_host_id"),
    );
    assert.equal(
      (
        await api("models/setup", { id: choice, goal: "Add an inbox" })
      ).status(),
      422,
    );
    assert.equal(calls.length, 5);
    console.log(
      "Plan consent, session, model isolation, streaming, photos, mail and sign-out passed",
    );
  }
} finally {
  child.kill();
  mock.close();
  await browser.close();
}
