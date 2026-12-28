import { parseDocument } from "htmlparser2";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { state, persist } from "./state.mjs";
import { pushWidgets } from "./push.mjs";

const require = createRequire(import.meta.url);
const dimensions = { small: [170, 170], medium: [364, 170], large: [364, 382] };
const valid = (id) =>
  typeof id === "string" &&
  /^[a-z0-9][a-z0-9-]{0,39}$/.test(id) &&
  !Object.hasOwn(Object.prototype, id);
const escape = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const list = () => Object.values(state.widgets ?? {});
export function board() {
  return {
    widgets: list().map(({ html, ...item }) => item),
    home: state.layout ?? [],
    sizes: Object.keys(dimensions),
    background: { dark: "#1c1c1e", light: "#ffffff" },
  };
}
// Treat all HTML, including model output, as data. Never load a URL or run a script.
export function blocks(html) {
  if (typeof html !== "string" || !html.trim() || html.length > 16000)
    throw Error();
  if (!/<[a-z]/i.test(html))
    return html
      .split(/\r?\n/)
      .map((line) => ({ text: line.trim().slice(0, 320), tag: "p" }))
      .filter((b) => b.text)
      .slice(0, 32);
  const result = [];
  function walk(node, depth = 0) {
    if (depth > 32 || result.length >= 32) return;
    if (node.type === "text") {
      const text = node.data.replace(/\s+/g, " ").trim().slice(0, 320);
      if (text) result.push({ text, tag: "p" });
      return;
    }
    if (
      ![
        "div",
        "article",
        "section",
        "p",
        "h1",
        "h2",
        "h3",
        "strong",
        "b",
        "span",
        "small",
        "li",
        "ol",
        "ul",
        "body",
        "html",
        "header",
        "main",
      ].includes(node.name)
    )
      return;
    const start = result.length;
    for (const child of node.children ?? []) walk(child, depth + 1);
    const color = node.attribs?.["data-color"];
    for (const item of result.slice(start)) {
      if (["strong", "b", "h1", "h2", "h3", "small", "li"].includes(node.name))
        item.tag = node.name;
      if (/^#[0-9a-f]{6}$/i.test(color)) item.color = color;
    }
  }
  for (const node of parseDocument(html).children) walk(node);
  if (!result.length) throw Error("No displayable text");
  return result;
}
function drawing(widget, family, scheme) {
  const [w, h] = dimensions[family];
  const light = scheme === "light";
  const bg = light ? "#ffffff" : "#1c1c1e";
  let y = 14;
  let svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    w +
    '" height="' +
    h +
    '" viewBox="0 0 ' +
    w +
    " " +
    h +
    '"><rect width="100%" height="100%" fill="' +
    bg +
    '"/>';
  for (const { text, tag, color } of blocks(widget.html)) {
    const large = tag === "h1";
    const strong = large || ["h2", "h3", "strong", "b"].includes(tag);
    const size = large
      ? w === 170
        ? 21
        : 28
      : strong
        ? 17
        : tag === "small"
          ? 11
          : 14;
    const fill =
      color ||
      (tag === "small"
        ? light
          ? "#666666"
          : "#bbbbbb"
        : light
          ? "#181818"
          : "#f5f5f5");
    const count = Math.floor((w - 32) / (size * (strong ? 0.67 : 0.6)));
    let rest = (tag === "li" ? "• " : "") + text;
    while (rest && y + size < h - 8) {
      let end =
        rest.length > count ? rest.lastIndexOf(" ", count) : rest.length;
      if (end < 1) end = count;
      y += size;
      svg +=
        '<text x="16" y="' +
        y +
        '" font-family="DejaVu Sans" font-weight="' +
        (strong ? 700 : 400) +
        '" font-size="' +
        size +
        '" fill="' +
        fill +
        '">' +
        escape(rest.slice(0, end)) +
        "</text>";
      y += 4;
      rest = rest.slice(end).trim();
    }
    y += 5;
  }
  return svg + "</svg>";
}
function changed() {
  persist();
  void pushWidgets().catch(() => {});
}
function put(id, title, html, size) {
  if (!valid(id) || !Object.hasOwn(dimensions, size)) throw Error();
  blocks(html);
  state.widgets ??= {};
  if (!state.widgets[id] && list().length >= 40) throw Error();
  const now = Date.now();
  state.widgets[id] = {
    id,
    title: String(title || id)
      .trim()
      .slice(0, 60),
    html,
    size,
    ready: true,
    version: randomUUID(),
    createdAt: state.widgets[id]?.createdAt ?? now,
    updatedAt: now,
  };
  state.layout ??= [];
  const placed = state.layout.find((w) => w.id === id);
  if (placed) placed.size = size;
  else state.layout.push({ id, size });
  changed();
}
function png(c, svg) {
  const { Resvg } = require("@resvg/resvg-js");
  const fontFiles = ["DejaVuSans", "DejaVuSans-Bold"].map((n) =>
    require.resolve("dejavu-fonts-ttf/ttf/" + n + ".ttf"),
  );
  const image = new Resvg(svg, {
    font: { fontFiles, loadSystemFonts: false },
    fitTo: { mode: "zoom", value: 3 },
  }).render();
  c.header("Content-Type", "image/png");
  return c.body(image.asPng());
}
export function attachWidgets(app, run, complete) {
  app.post("/api/widgets/preview", async (c) => {
    const { size, html, scheme } = await c.req.json();
    if (!Object.hasOwn(dimensions, size))
      return c.json({ error: "Unknown size" }, 400);
    return png(c, drawing({ html }, size, scheme));
  });
  app.get("/api/widgets", (c) => c.json(board()));
  app.put("/api/home/widgets", async (c) => {
    const { items } = await c.req.json();
    if (
      !Array.isArray(items) ||
      items.length > 40 ||
      new Set(items.map((x) => x.id)).size !== items.length ||
      items.some(
        (x) =>
          !valid(x.id) ||
          !state.widgets?.[x.id] ||
          !Object.hasOwn(dimensions, x.size),
      )
    )
      return c.json({ error: "Invalid layout" }, 400);
    state.layout = items.map(({ id, size }) => ({ id, size }));
    changed();
    return c.json(board());
  });
  app.put("/api/widgets/:id", async (c) => {
    const { title, html, size = "medium" } = await c.req.json();
    put(c.req.param("id"), title, html, size);
    return c.json(board());
  });
  app.delete("/api/widgets/:id", (c) => {
    const id = c.req.param("id");
    if (!valid(id) || !state.widgets?.[id]) return c.notFound();
    delete state.widgets[id];
    state.layout = (state.layout ?? []).filter((w) => w.id !== id);
    changed();
    return c.json({ ok: true });
  });
  app.get("/api/widgets/:id/:format", (c) => {
    const { id, format } = c.req.param();
    const family = c.req.query("family") || "medium";
    if (
      !valid(id) ||
      !state.widgets?.[id] ||
      !Object.hasOwn(dimensions, family)
    )
      return c.notFound();
    if (format === "source") return c.json(state.widgets[id]);
    const svg = drawing(state.widgets[id], family, c.req.query("scheme"));
    if (format === "page") {
      c.header(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      );
      return c.html(
        '<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0}svg{display:block;width:100%;height:auto}</style>' +
          svg,
      );
    }
    if (format !== "image") return c.notFound();
    return png(c, svg);
  });
  app.post("/api/widgets/ask", async (c) => {
    const { id, text, widget, size = "medium" } = await c.req.json();
    if (
      !text?.trim() ||
      !Object.hasOwn(dimensions, size) ||
      (widget && (!valid(widget) || !state.widgets?.[widget]))
    )
      return c.json({ error: "Invalid widget" }, 400);
    const prior = state.widgets?.[widget];
    run(c, id, async (signal) => {
      const response = await complete(
        "Create a compact static widget. Return only simple HTML, using h1, small and p. No code fences, scripts, links or CSS. Up to 40 words. Never invent live data. Existing content: " +
          (prior?.html || "") +
          "\nRequest: " +
          text,
        "widget-" + randomUUID(),
        signal,
      );
      if (prior && state.widgets?.[widget] !== prior) throw Error();
      const html = response.replace(/^```(?:html)?|```$/gi, "").trim();
      put(widget || randomUUID(), blocks(html)[0].text, html, size);
      return "Widget saved to Home.";
    });
    return c.json({ ok: true });
  });
}
