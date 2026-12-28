import { parseDocument } from "htmlparser2";

// Never copy attributes, URLs, styles, SVG, form controls, frames or scripts.
const tags = new Set([
  "article", "section", "header", "footer", "div", "span", "p", "br", "hr",
  "h1", "h2", "h3", "h4", "h5", "h6", "strong", "b", "small", "em", "i",
  "s", "u", "mark", "pre", "code", "kbd", "sub", "sup", "blockquote",
  "ol", "ul", "li", "dl", "dt", "dd", "table", "thead", "tbody", "tfoot",
  "tr", "th", "td", "caption", "details", "summary",
]);
const wrappers = new Set(["html", "body", "main", "a"]);
type Node = ReturnType<typeof parseDocument>["children"][number];
export type Content = string | { tag: string; children: Content[] };

export function staticMarkup(html: string): Content[] {
  if (html.length > 128_000) return ["Preview too large."];
  let remaining = 4096;
  function visit(nodes: Node[], depth: number): Content[] {
    const output: Content[] = [];
    if (depth > 32) return output;
    for (const node of nodes) {
      if (--remaining < 0) break;
      if (node.type === "text") output.push(node.data);
      if (node.type !== "tag") continue;
      if (tags.has(node.name)) {
        output.push({ tag: node.name, children: visit(node.children, depth + 1) });
      } else if (wrappers.has(node.name)) {
        output.push(...visit(node.children, depth + 1));
      }
    }
    return output;
  }
  return visit(parseDocument(html).children, 0);
}
