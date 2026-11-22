// Diagrams in a note's text: where the Mermaid blocks are, and a flowchart turned the
// other way round when that reads larger on the page.

export const MERMAID = /^( {0,3})(`{3,}|~{3,})[ \t]*mermaid[^\n]*\n([\s\S]*?)^ {0,3}\2[ \t]*$/gm;

/** The Mermaid diagrams in a note's text, in order. */
export function mermaidSources(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(new RegExp(MERMAID.source, 'gm'))) out.push(m[3]);
  return out;
}

// A flowchart turned the other way: top-down becomes left-to-right and back. A diagram
// that is wide and shallow often reads far larger as the other.
export function turnFlowchart(code: string): string | null {
  const swap: Record<string, string> = { TD: 'LR', TB: 'LR', LR: 'TD', BT: 'RL', RL: 'BT' };
  const m = /^(\s*(?:flowchart|graph)\s+)(TD|TB|LR|BT|RL)\b/m.exec(code);
  if (!m) return null;
  return code.slice(0, m.index) + m[1] + swap[m[2]] + code.slice(m.index + m[0].length);
}
