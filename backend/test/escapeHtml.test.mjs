import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, truncate } from "../dist/embed/escapeHtml.js";
import { renderEmbedPage } from "../dist/embed/renderPage.js";

test("escapeHtml escapes every HTML-significant character", () => {
  assert.equal(escapeHtml(`<script>"a" & 'b'</script>`), "&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;");
});

test("truncate cuts on code points and adds an ellipsis", () => {
  assert.equal(truncate("abcdef", 4), "abc…");
  assert.equal(truncate("short", 10), "short");
  assert.equal(truncate("😀😀😀😀", 3), "😀😀…");
});

test("rendered page escapes every value written into it", () => {
  const hostile = `"><script>alert(1)</script>`;
  const html = renderEmbedPage(
    {
      platform: "x",
      title: hostile,
      description: hostile,
      image: `https://pbs.twimg.com/a.jpg?x=${hostile}`,
      video: { url: `https://video.twimg.com/v.mp4?x=${hostile}`, width: 1, height: 2 },
    },
    `https://x.com/a/status/1?q=${hostile}`
  );
  assert.ok(!html.includes("<script>"), html);
  assert.ok(!html.includes(`"><`), html);
  assert.ok(html.includes("&quot;&gt;&lt;script&gt;"));
});
