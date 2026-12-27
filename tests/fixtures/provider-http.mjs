// Run the same in-process provider fixtures for Rust over loopback HTTP.
import "./connection-providers.mjs";
import { createServer } from "node:http";
const server = createServer(async (req, res) => {
  try {
    let body = "";
    for await (const chunk of req) body += chunk;
    const answer = await fetch(req.url.slice(1), {
      redirect: "error", method: req.method,
      headers: { Authorization: req.headers.authorization }, body,
    });
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  } catch {
    res.writeHead(500).end();
  }
});
server.listen(0, "127.0.0.1", () => process.send(server.address().port));
process.on("disconnect", () => server.close());
