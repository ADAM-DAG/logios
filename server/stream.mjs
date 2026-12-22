/** Decode OpenAI SSE and Ollama NDJSON without splitting multibyte characters. */
export async function readReply(response, publish) {
  const type = response.headers.get("content-type") || "";
  const sse = type.includes("text/event-stream");
  if (!sse && !type.includes("ndjson")) {
    const result = await response.json();
    const text =
      result.choices?.[0]?.message?.content ?? result.message?.content;
    if (typeof text !== "string" || !text) throw Error("Empty model response");
    return text;
  }
  let pending = "",
    text = "",
    finished = false;
  function consume(line) {
    if (sse && !line.startsWith("data:")) return;
    const value = (sse ? line.slice(5) : line).trim();
    if (!value) return;
    if (value === "[DONE]") {
      finished = true;
      return;
    }
    const frame = JSON.parse(value);
    if (frame.error) throw Error("Generation failed");
    const choice = frame.choices?.[0];
    const delta = choice?.delta?.content ?? frame.message?.content;
    if (typeof delta === "string" && delta) {
      text += delta;
      if (text.length > 1000000) throw Error("Response too long");
      publish?.(text);
    }
    if (choice?.finish_reason || frame.done) finished = true;
  }
  for await (const part of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (pending + part).split("\n");
    pending = lines.pop();
    if (pending.length > 2000000) throw Error("Invalid stream");
    for (const line of lines) consume(line);
  }
  if (pending) consume(pending);
  if (!text || !finished) throw Error("Interrupted response");
  return text;
}
