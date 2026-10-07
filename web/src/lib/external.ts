const URL_PART = String.raw`((?:https?:)?\/\/[^\s"'()<>\x60]+)`;

// Things that make the browser *load* a file: src=, <link href>, CSS url()/@import, JS module imports.
// Plain <a href> links are left out on purpose: they only open when clicked.
const PATTERNS = [
  String.raw`\bsrc\s*=\s*["']?`,
  String.raw`<link\b[^>]*?\bhref\s*=\s*["']?`,
  String.raw`url\(\s*["']?`,
  String.raw`@import\s+(?:url\(\s*)?["']?`,
  String.raw`\bfrom\s+["']`,
  String.raw`\bimport\(\s*["']`,
].map((p) => new RegExp(p + URL_PART, 'gi'));

/** Hosts a lesson loads files from, so we can warn that it needs internet (or will be blocked). */
export function externalHosts(html: string): string[] {
  const hosts = new Set<string>();
  for (const re of PATTERNS) {
    for (const m of html.matchAll(re)) {
      try {
        hosts.add(new URL(m[1].startsWith('//') ? `https:${m[1]}` : m[1]).host);
      } catch {
        /* ignore malformed */
      }
    }
  }
  return [...hosts].sort();
}

export function isAllowed(host: string, allowlist: string[]) {
  return allowlist.some((a) => {
    try {
      return new URL(a).host === host;
    } catch {
      return false;
    }
  });
}
