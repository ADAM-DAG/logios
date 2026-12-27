import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const [runner, helper, home] = process.argv.slice(2);
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString();
  res.setHeader("Content-Type", "application/json");
  switch (req.url) {
    case "/api/login":
      // A stalled server must leave the local dashboard and Cancel usable.
      writeFileSync(join(home, "login-started"), "");
      return;
    case "/v1/models":
      return res.end(JSON.stringify({data: [{id:"fixture-editor"}]}));
    case "/v1/chat/completions": {
      const {messages, model} = JSON.parse(body);
      assert.equal(model, "fixture-editor");
      if (messages.length === 1) {
        assert.match(messages[0].content, /Suggest a Logios setup.*\nGoal: Chat and dictation/);
        assert.doesNotMatch(messages[0].content, /127.0.0.1|fixture-editor/);
        return res.end(JSON.stringify({choices:[{message:{content:'["chat","dictation"]'}}]}));
      }
      const content = messages[1].content === "hello world." ? "Hello world." : "Meet at 8.";
      return res.end(JSON.stringify({choices:[{message:{content}}]}));
    }
    case "/health":
      return res.end("{}");
    case "/v1/audio/transcriptions":
      if (body.includes("RIFF")) {
        assert.match(body, /speech.wav/);
        return res.end(JSON.stringify({text:"Hello! This is a dictation test."}));
      }
      assert.match(body, /placeholder/);
      assert.match(body, /name="language"\r\n\r\nen/);
      return res.end(JSON.stringify({text:"Sample response."}));
    default:
      res.writeHead(404);
      res.end("{}");
  }
}).listen(0, "127.0.0.1");
await once(server, "listening");
const board = spawn(helper, ["companion"], {env:{PATH:process.env.PATH,LOGIOS_HOME:home+"-board",LOGIOS_SERVICES:""}});
const [line] = await once(board.stdout,"data");
const link = new URL(line.toString().trim());
assert.match(link.hash,/^#ticket=[a-f0-9]{64}$/);
try {
  const url = "http://127.0.0.1:" + server.address().port;
  mkdirSync(home, {mode:0o700});
  const file = Buffer.from("Mail download check");
  const hash = createHash("sha256").update(file).digest("hex");
  writeFileSync(join(home, "mail-file-"+hash), file, {mode:0o600});
  writeFileSync(join(home, "settings.json"), JSON.stringify({
    sentMail:[{id:"fixture",files:[{hash,name:"Fixture.txt",size:file.length}]}],
    plugins: {compatible:{url:url+"/v1"}, speech:{url}}, drafts:{}, status:{},
  }), {mode:0o600});
  // The actual packaged CLI must target only the checked alias. No network or Docker.
  // Each dashboard connection consumes a fresh single-use ticket, just like SSH.
  symlinkSync(helper, join(home, "dashboard-helper"));
  writeFileSync(join(home, "ssh"), `#!/bin/sh
set -eu
while [ "$#" -gt 2 ]; do shift; done
[ "$1" = lab ] || exit 10
case "$2" in
  "docker exec logios-board-1 logios phone-pair")
    echo '{"origin":"https://lab.example.ts.net:8444","code":"${"a".repeat(64)}","expires":${Date.now()+120000}}'
    exit 0 ;;
  "docker exec logios-board-1 logios phone-revoke")
    exit 0 ;;
  *"logios_hermes_models"*)
    echo '{"provider":"nous","current":"studio/medium","models":["studio/medium","studio/small","studio/large","studio/fast","studio/reasoning"]}'
    exit 0 ;;
  *"logios_hermes_login"*)
    echo '{"phase":"device","url":"https://portal.nousresearch.com/device","code":"ABCD-1234","access_token":"discard-me"}'
    /bin/sleep 2
    echo '{"phase":"authorized"}'
    echo '{"phase":"models","models":["test-model","openai/gpt-6-test","openai/gpt-oss-20b"]}'
    read -r idx
    [ "$idx" = 1 ] || exit 12
    echo '{"phase":"connected"}'
    exit 0 ;;
  *"logios.py ticket && cat >/dev/null")
    LOGIOS_HOME="$HOME-board" "$HOME/dashboard-helper" ticket
    exec /bin/cat ;;
esac
/bin/cat >/dev/null
case "$2" in
  *"save plan")
    port=${link.port}
    if [ -f "$HOME/slow-login" ]; then port=${server.address().port}; fi
    echo '{"ok":true,"installed":true,"private_https":false,"services":["hermes"],"ports":{"dashboard":'"$port"',"automation":5679}}' ;;
  *"preview plan --port 8787 --services core --new-only")
    echo '{"ok":true,"platform":"Linux · x86_64","installed":false,"services":[],"ports":{"dashboard":8787},"action":"install","state":"planned","starter_models":false,"docker":"28.1"}' ;;
  *"save apply --port 8787 --services core --new-only")
    echo '{"ok":true,"services":[],"ports":{"dashboard":8787},"state":"running","checks":{"Dashboard":"up"}}' ;;
  *"preview plan --port 8787 --services hermes --new-only")
    echo '{"ok":true,"platform":"Linux · x86_64","installed":false,"services":["hermes"],"ports":{"dashboard":8787},"action":"install","state":"planned","starter_models":false,"docker":"28.1"}' ;;
  *"save apply --port 8787 --services hermes --new-only")
    echo '{"ok":false,"state":"failed","problem":"network_pool","issues":["discard-me"]}'
    exit 1 ;;
  *"preview add-dictation --port ${link.port}")
    echo '{"ok":true,"state":"ready"}' ;;
  *"preview status")
    echo '{"ok":false,"state":"unhealthy","installed":true,"private_https":false,"current":["hermes"],"ports":{"dashboard":8787},"services":["hermes"],"checks":{"Dashboard":"up","Hermes":"down","untrusted":"discard-me"}}'
    exit 1 ;;
  *"save apply --port 8787 --services hermes --resume-only")
    echo '{"ok":true,"services":["hermes"],"ports":{"dashboard":8787},"state":"running","checks":{"Dashboard":"up","Hermes":"up"}}' ;;
  *) exit 11 ;;
esac
`, {mode:0o700});
  const proc = spawn(runner, [helper, home], {stdio:"inherit", timeout:process.env.TUTORIAL_SHOTS ? 150000 : 90000});
  const [code] = await once(proc, "exit");
  assert.equal(code, 0);
} finally {
  board.stdin.end();
  server.close();
}
