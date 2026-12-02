/** Escapes text for HTML, including quotes, so it is safe inside attribute values too. */
export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Small markdown reader: headings, lists, bold, code, wikilinks. shortcut: no tables or nested lists; swap in a markdown library if notes need them. */
export function toHtml(md: string, title = "", canOpen?: (id: string) => boolean) {
  let body = md.replace(/^---\n[\s\S]*?\n---\n?/, "").replace(/<!--[\s\S]*?-->/g, "");
  // The view already shows the title as its heading.
  const h1 = /^\s*# +(.*)\n/.exec(body);
  if (h1 && h1[1].trim() === title) body = body.slice(h1[0].length);
  const inline = (t: string) => {
    // Wikilinks become finished HTML first and go back in last, so the code and bold rules never reach inside an attribute.
    const links: string[] = [];
    return esc(t.replace(/\0/g, ""))
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, id, label) => {
        links.push(canOpen && !canOpen(id)
          ? `<span class="text-ink-3">${label ?? id}</span>` // a note this view cannot open: plain text, not a dead link
          : `<a href="#" data-note="${id}" class="text-accent-text underline decoration-line-strong underline-offset-2">${label ?? id}</a>`);
        return `\0${links.length - 1}\0`;
      })
      .replace(/`([^`]+)`/g, '<code class="rounded bg-hover px-1 font-mono text-[12px]">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong class="font-medium text-ink">$1</strong>')
      .replace(/\0(\d+)\0/g, (_, i) => links[+i]);
  };
  return body.split("\n").map((l) => {
    const h = /^(#{1,4})\s+(.*)/.exec(l);
    if (h) return `<h3 class="mt-4 mb-1 text-[13.5px] font-medium text-ink">${inline(h[2])}</h3>`;
    if (/^\s*[-*]\s+/.test(l)) return `<p class="pl-3 -indent-3 before:content-['•_'] before:text-ink-4">${inline(l.replace(/^\s*[-*]\s+/, ""))}</p>`;
    return l.trim() ? `<p>${inline(l)}</p>` : "";
  }).join("");
}

