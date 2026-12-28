import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const [runner, helper, home] = process.argv.slice(2);
// Separate mailbox fixture. Only the two packaged Rust processes handle
// approval keys, user settings, setup, widget and chat requests.
const boxes = ["Studio", "Personal"].map((label, i) => ({
  id: String(i + 1).repeat(20), user: label.toLowerCase() + "@example.invalid",
  label, online: true, sending: true,
}));
const senders = ["Mae Chen", "Team Calendar", "Eli Ramos", "Noor de Vries", "Sam Rivera"];
const subjects = ["Review the design notes", "Friday planning", "Feedback on the new layouts",
  "Library booking", "Studio space confirmed", "Workshop schedule", "Weekly progress"];
const rows = Array.from({length: 288}, (_, i) => ({
  id: (i+1).toString(16).padStart(32,"0"), account:boxes[i%2].id, mailbox:boxes[i%2].user,
  from: senders[i%5], address: "contact"+i+"@example.invalid", to: boxes[i%2].user,
  subject: subjects[i%7] + " · " + (i+1), state:"open", bucket:"needs", unread:i%3===0,
  body: "Hi Alex,\n\nHere are the changes we discussed at the studio. Could you check the notes before Friday?\n\nThanks,\n" + senders[i%5],
  receivedAt:Date.now()-i*600000, files:i%7 === 0 ? [{name:"Notes.txt",size:132}] : []
}));
let started = false, retried = false;
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString();
  res.setHeader("Content-Type", "application/json");
  if (req.headers.cookie === "logios=synthetic") {
    const path = req.url.split("?")[0];
    const data = body && JSON.parse(body);
    const send = value => res.end(JSON.stringify(value));
    switch (path) {
      case "/api/chat":
        assert.equal(started, false);
        assert.equal(data.id, "fixture");
        started = true;
        res.writeHead(200, {"Content-Type":"text/event-stream"});
        return res.end('data: {"type":"state","text":"Partial"}\n\n');
      case "/api/chat/runs/fixture":
        assert(started);
        if (!retried) {
          retried = true;
          res.writeHead(503);
          return res.end("{}");
        }
        res.writeHead(200, {"Content-Type":"text/event-stream"});
        return res.end('data: {"type":"done","text":"Resumed"}\n\n');
      case "/api/snapshot": return send({
        overview:{},machines:[],sources:{t3:{ok:true}},startedToday:4,settledTotal:16,
        usage:Array.from({length:14},(_,i)=>({date:Date.now()-(13-i)*86400000,tokens:{Local: 2500+(i*2213)%6000, Studio:4500+(i*1271)%4000}})),
        projects:[{project:"Notebook",tokens:82000},{project:"Studio",tokens:47000}],
        threads:["Review icon sizes", "Improve keyboard navigation", "Update the guide"].map((title,i)=>({
          title, id:"thread-"+i,project:i?"Studio":"Notebook",provider:"Local",model:"Studio assistant",
          updatedAt:Date.now()-i*500000,startedAt:Date.now()-3600000,tokens:14400,status:["waiting","running","finished"][i]
        }))
      });
      case "/api/services": return send({ready:true});
      case "/api/widgets": return send({home:[],widgets:[]});
      case "/api/mail/workspace": return send({boxes,rows,drafts:[],groups:[]});
      case "/api/mail/search":
        assert.equal(data.folder, "all");
        return send({rows:rows.filter(r=>r.subject.includes(data.term)),cursors:{},gaps:[]});
      case "/api/mail/status":
        assert.equal(data.ids.length, 6);
        for (const row of rows) if (data.ids.includes(row.id)) row.state = data.status;
        return send({ok:true});
      case "/api/redirect":
        res.writeHead(302,{Location:"/api/forbidden"}); return res.end();
      default: assert.fail("Unexpected fixture request");
    }
  }
  switch (req.url) {
    case "/api/login":
      if (JSON.parse(body).ticket === "0".repeat(64)) {
        res.setHeader("Set-Cookie","logios=synthetic; HttpOnly; Path=/; SameSite=Strict");
        return res.end("{}");
      }
      // A stalled server must leave the local dashboard and Cancel usable.
      writeFileSync(join(home, "login-started"), "");
      return;
    case "/v1/models":
      return res.end(JSON.stringify({data: [{id:"fixture-editor"}]}));
    case "/v1/chat/completions": {
      const {messages, model, stream} = JSON.parse(body);
      assert.equal(model, "fixture-editor");
      if (Array.isArray(messages[0].content)) {
        assert.equal(messages[0].content[0].text, "Describe this widget");
        assert.match(messages[0].content[1].image_url.url, /^data:image\/jpeg;base64,/);
      } else if (messages.length === 1 && messages[0].content.startsWith("Create a compact static widget")) {
        return res.end(JSON.stringify({choices:[{message:{content:"<h1>Studio</h1><p>Meet on Monday</p>"}}]}));
      }
      if (stream) {
        res.setHeader("Content-Type","text/event-stream");
        for (const content of ["Native ", "stream"]) {
          res.write("data: "+JSON.stringify({choices:[{delta:{content}}]})+"\n\n");
          await new Promise(resolve=>setTimeout(resolve,100));
        }
        return res.end("data: [DONE]\n\n");
      }
      if (messages.length === 1 && messages[0].content.startsWith("Plan a Logios installation")) {
        assert.doesNotMatch(messages[0].content,/127.0.0.1|fixture-editor/);
        return res.end(JSON.stringify({choices:[{message:{content:'{"models":"model","speech":"install"}'}}]}));
      }
      if (messages.length === 1 && messages[0].content.startsWith("Suggest a Logios setup")) {
        assert.match(messages[0].content, /Suggest a Logios setup.*\nGoal: Chat and dictation/);
        assert.doesNotMatch(messages[0].content, /127.0.0.1|fixture-editor/);
        return res.end(JSON.stringify({choices:[{message:{content:'["chat","dictation"]'}}]}));
      }
      if (messages.length === 1) return res.end(JSON.stringify({choices:[{message:{content:"LOGIOS"}}]}));
      const content = messages[1].content === "hello world." ? "Hello world." : "Meet at 8.";
      return res.end(JSON.stringify({choices:[{message:{content}}]}));
    }
    case "/health":
      return res.end("{}");
    case "/v1/audio/transcriptions":
      if (body.includes("RIFF")) {
        assert.match(body, /speech\.wav/);
        assert.doesNotMatch(body, /private-name/);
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
    accounts:[{label:"Studio",host:"127.0.0.1",port:1,user:"studio@example.invalid"}],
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
  const proc = spawn(runner, [helper, home, String(server.address().port)], {env:{...process.env,LOGIOS_T3_DIR:home},stdio:"inherit", timeout:process.env.TUTORIAL_SHOTS ? 150000 : 90000});
  const [code] = await once(proc, "exit");
  assert.equal(code, 0);
} finally {
  board.stdin.end();
  server.close();
}
