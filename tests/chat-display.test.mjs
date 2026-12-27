import assert from "node:assert/strict";
import { test } from "node:test";
import { staticMarkup } from "../src/ui/staticMarkup.ts";
import { webLink, imageSource } from "../src/features/chat/media.ts";

test("chat markup contains only inert text and formatting", () => {
  const output = staticMarkup('<body><meta http-equiv="refresh" content="1"><script>hidden</script>' +
    '<style>hidden</style><p class="hidden" onclick="hidden">Hello <strong>there</strong></p>' +
    '<iframe></iframe><svg><text>hidden</text></svg><a href="https://example.org">label</a></body>');
  assert.deepEqual(output, [
    { tag: "p", children: ["Hello ", { tag: "strong", children: ["there"] }] },
    "label",
  ]);
  assert.equal(staticMarkup("x".repeat(130_000))[0], "Preview too large.");
  assert(staticMarkup("<br>".repeat(5000)).length <= 4096);
});

test("chat images do not send local paths or make automatic third-party requests", () => {
  assert.equal(imageSource("data:image/png;base64,QQ==").kind, "inline");
  assert.equal(imageSource("https://example.org/image.jpg").kind, "link");
  for (const ref of ["file:///tmp/image.jpg", "/tmp/image.jpg", "data:image/svg+xml;base64,QQ==",
    "http://example.org/image.jpg", "/api/media/file?path=test", "https://name@example.org/"]) {
    assert.equal(imageSource(ref), null);
  }
  assert.equal(webLink("logios://mail"), null);
  assert.equal(webLink("https://example.org/").hostname, "example.org");
});
