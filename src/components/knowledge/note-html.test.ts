// Run: npm test
import assert from "node:assert/strict";
import { toHtml } from "./note-html.ts";

// A quote in a wikilink must not break out of the data-note attribute.
const evil = toHtml('[[x" onmouseover="alert(1)" style="position:fixed]] and [[a\'b|<img src=x onerror=alert(1)>]]');
for (const tag of evil.match(/<a [^>]*>/g) ?? []) assert.match(tag, /^<a href="#" data-note="[^"]*" class="[^"]*">$/, "attribute injected");
assert.ok(!/<img/.test(evil), "tag injected");
assert.ok(evil.includes('data-note="x&quot; onmouseover=&quot;alert(1)&quot; style=&quot;position:fixed"'));
// Plain text and code are escaped too.
assert.ok(!toHtml("<script>alert(1)</script> `<b>`").includes("<script"));
// A leading H1 equal to the title is dropped; other headings stay.
assert.ok(!toHtml("# My note\n\ntext", "My note").includes("My note"));
assert.ok(toHtml("# Other\n\ntext", "My note").includes("Other"));
// Links the view cannot open render as plain text.
const some = toHtml("[[a]] and [[b|Bee]]", "", (id) => id === "a");
assert.ok(some.includes('data-note="a"') && !some.includes('data-note="b"') && some.includes('<span class="text-ink-3">Bee</span>'));
console.log("note-html: ok");
