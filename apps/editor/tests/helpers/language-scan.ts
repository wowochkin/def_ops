export const FORBIDDEN_WORDS = ['победитель', 'очки', 'игрок', 'выиграл', 'проиграл'] as const;

const LATIN_WORD = /[A-Za-z]{3,}/g;
const CODE_TOKEN = /[A-Z][A-Z_]{2,}/g;

export function findLatinTokens(text: string): readonly string[] {
  const hits = new Set<string>();
  for (const match of text.matchAll(LATIN_WORD)) {
    const token = match[0];
    if (token.toUpperCase() === 'UTC') continue;
    hits.add(token);
  }
  for (const match of text.matchAll(CODE_TOKEN)) {
    const token = match[0];
    if (token.startsWith('UTC')) continue;
    hits.add(token);
  }
  return [...hits].sort();
}

export function findForbiddenWords(text: string): readonly string[] {
  const lower = text.toLowerCase();
  const hits: string[] = [];
  for (const word of FORBIDDEN_WORDS) {
  const re = new RegExp(`(?:^|[^\\p{L}])${word}(?:[^\\p{L}]|$)`, 'iu');
    if (re.test(lower)) hits.push(word);
  }
  return hits;
}

export function visibleStrings(root: ParentNode): string {
  const chunks: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (el.classList.contains('maplibregl-ctrl-attrib')) return;
      for (const attr of ['aria-label', 'title', 'placeholder'] as const) {
        const value = el.getAttribute(attr);
        if (value) chunks.push(value);
      }
    }
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.textContent?.trim();
      if (value) chunks.push(value);
    }
    for (const child of node.childNodes) walk(child);
  };
  walk(root);
  return chunks.join('\n');
}