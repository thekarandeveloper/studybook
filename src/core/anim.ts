// Animated diagrams: a drawing that explains itself a step at a time.
//
// A note holds one as a fenced block of JSON, because that is the thing an agent writes
// without a slip. Everything here is the reading of that block and the working out of
// what is on the page at each step; the drawing and the playing are in ui/anim.ts.
//
//   ```sb-anim
//   {
//     "title": "How the tax is worked out",
//     "nodes": [
//       {"id": "a", "at": [1, 1], "text": "Gross salary"},
//       {"id": "b", "at": [2, 1], "text": "minus 75,000", "kind": "op"},
//       {"id": "c", "at": [3, 1], "text": "Taxable", "kind": "out"}
//     ],
//     "links": [["a", "b"], ["b", "c", "standard deduction"]],
//     "steps": [
//       {"say": "Start with what the employer pays", "on": ["a"]},
//       {"say": "Take the deduction off", "on": ["a", "a>b", "b"]},
//       {"say": "What is left is taxed", "on": ["a", "a>b", "b", "b>c", "c"]}
//     ]
//   }
//   ```
//
// Leave the steps out and it reveals one thing at a time by itself, which is enough for
// most drawings and is the shortest thing to write.

export type NodeKind = 'in' | 'op' | 'out' | 'note';
const KINDS: NodeKind[] = ['in', 'op', 'out', 'note'];

export interface AnimNode {
  id: string;
  col: number;
  row: number;
  text: string;
  kind: NodeKind;
  /** A line about this box, shown when the pointer rests on it. Taken from the step it
   *  first appears in when the author does not give one. */
  say: string;
}

export interface AnimLink {
  /** "a>b", which is also what a step names it by. */
  id: string;
  from: string;
  to: string;
  label: string;
  /** A link that goes back the way it came, drawn around rather than through. */
  back: boolean;
}

export interface AnimStep {
  say: string;
  on: string[];
  /** How long this step holds, in milliseconds. */
  hold: number;
}

export interface Scene {
  title: string;
  cols: number;
  rows: number;
  nodes: AnimNode[];
  links: AnimLink[];
  steps: AnimStep[];
  /** Start again at the end, quietly. */
  loop: boolean;
}

export const DEFAULT_HOLD = 2600;
const MAX_NODES = 24;

export interface ParseResult {
  scene: Scene | null;
  /** What is wrong with it, in the words the note's writer needs. */
  error: string;
}

/** A value out of somebody's JSON, as words: anything that is not text is no text. */
function words(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

export function parseScene(body: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(body.trim());
  } catch (e) {
    return { scene: null, error: `this is not valid JSON: ${(e as Error).message}` };
  }
  const o = raw as Record<string, unknown>;
  const nodesIn = Array.isArray(o.nodes) ? o.nodes : [];
  if (!nodesIn.length) return { scene: null, error: 'a diagram needs at least one node' };
  if (nodesIn.length > MAX_NODES) return { scene: null, error: `${nodesIn.length} nodes is more than a page can hold; keep it under ${MAX_NODES}` };

  const nodes: AnimNode[] = [];
  const seen = new Set<string>();
  for (const [i, n] of nodesIn.entries()) {
    const x = n as Record<string, unknown>;
    const id = words(x.id).trim();
    if (!id) return { scene: null, error: `node ${i + 1} has no id` };
    if (seen.has(id)) return { scene: null, error: `two nodes are called "${id}"` };
    seen.add(id);
    const at = Array.isArray(x.at) ? x.at : [];
    const col = Math.max(1, Math.round(Number(at[0]) || 1));
    const row = Math.max(1, Math.round(Number(at[1]) || 1));
    const kind = KINDS.includes(x.kind as NodeKind) ? (x.kind as NodeKind) : 'in';
    nodes.push({ id, col, row, text: words(x.text) || id, kind, say: words(x.say).trim() });
  }

  const links: AnimLink[] = [];
  for (const l of Array.isArray(o.links) ? o.links : []) {
    const arr = Array.isArray(l) ? l : [(l as Record<string, unknown>)?.from, (l as Record<string, unknown>)?.to, (l as Record<string, unknown>)?.label];
    const from = String(arr[0] ?? '').trim();
    const to = String(arr[1] ?? '').trim();
    if (!seen.has(from) || !seen.has(to)) return { scene: null, error: `the link ${from || '?'} to ${to || '?'} names a node that is not there` };
    if (from === to) continue;
    const a = nodes.find(n => n.id === from)!;
    const b = nodes.find(n => n.id === to)!;
    // Only a link that goes back along the row is drawn round the outside; straight up
    // its own column is a straight line like any other.
    links.push({ id: `${from}>${to}`, from, to, label: String(arr[2] ?? ''), back: b.col < a.col });
  }

  const ids = new Set<string>([...seen, ...links.map(l => l.id)]);
  let steps: AnimStep[] = [];
  const stepsIn = Array.isArray(o.steps) ? o.steps : [];
  for (const s of stepsIn) {
    const x = s as Record<string, unknown>;
    const on = (Array.isArray(x.on) ? x.on : []).map(v => String(v).replace(/\s*->\s*/, '>').trim()).filter(v => ids.has(v));
    steps.push({ say: words(x.say).trim(), on, hold: Math.max(600, Math.round(Number(x.hold) || DEFAULT_HOLD)) });
  }
  if (!steps.length) steps = autoSteps(nodes, links);

  const cols = Math.max(...nodes.map(n => n.col));
  const rows = Math.max(...nodes.map(n => n.row));
  return {
    scene: {
      title: words(o.title).trim(),
      cols, rows, nodes, links, steps,
      loop: o.loop !== false,
    },
    error: '',
  };
}

// No steps given: the drawing builds itself, one node and the link that reached it at a
// time, in reading order. The commonest diagram needs nothing more than this.
export function autoSteps(nodes: AnimNode[], links: AnimLink[]): AnimStep[] {
  const order = [...nodes].sort((a, b) => (a.row - b.row) || (a.col - b.col));
  const on: string[] = [];
  const steps: AnimStep[] = [];
  for (const n of order) {
    for (const l of links) if (l.to === n.id && on.includes(l.from)) on.push(l.id);
    on.push(n.id);
    steps.push({ say: n.text, on: [...on], hold: DEFAULT_HOLD });
  }
  // Anything left (a link back, a link between two things already up) comes last.
  const rest = links.filter(l => !on.includes(l.id)).map(l => l.id);
  if (rest.length) steps.push({ say: steps[steps.length - 1]?.say || '', on: [...on, ...rest], hold: DEFAULT_HOLD });
  return steps;
}

/** The line each box shows when the pointer rests on it: its own, or the step it arrives in. */
export function blurbs(scene: Scene): Map<string, string> {
  const out = new Map<string, string>();
  for (const n of scene.nodes) if (n.say) out.set(n.id, n.say);
  for (const step of scene.steps) {
    for (const id of step.on) {
      if (!out.has(id) && step.say) out.set(id, step.say);
    }
  }
  return out;
}

/** What is on the page at this step, and what has only just arrived. */
export function stateAt(scene: Scene, i: number): { on: Set<string>; fresh: Set<string> } {
  const step = scene.steps[Math.max(0, Math.min(scene.steps.length - 1, i))];
  const before = i > 0 ? scene.steps[i - 1].on : [];
  const on = new Set(step?.on || []);
  const fresh = new Set([...on].filter(x => !before.includes(x)));
  return { on, fresh };
}

/** How long the whole thing runs, for the rail under it. */
export function runtime(scene: Scene): number {
  return scene.steps.reduce((n, s) => n + s.hold, 0);
}
