// What the job market says about one skill, opened in place under a topic of the contents
// or a skill of the library: how wanted it is, the lines from the jobs that ask for it,
// the questions asked about it, and the other notes that teach it.

import type { MarketService } from './market.ts';
import { evidence } from '../core/market/skills.ts';
import { questionsFor, topicKey, whyOf, type SkillStat, type TopicRef } from '../core/market/insight.ts';

export function drawSkillCard(el: HTMLElement, m: MarketService, k: SkillStat, here?: string): HTMLElement {
  const { market } = m.read();
  const box = el.createDiv({ cls: 'sb-skill-card' });
  const top = box.createDiv({ cls: 'sb-skill-card-top' });
  top.createSpan({ cls: `sb-skill-card-stars is-t${k.tier}`, text: '★'.repeat(Math.max(1, k.tier)) });
  top.createSpan({ cls: 'sb-skill-card-t', text: k.label });
  if (k.trend !== undefined && Math.abs(k.trend) >= 0.02) {
    top.createSpan({ cls: `sb-skill-card-trend ${k.trend > 0 ? 'is-up' : 'is-down'}`, text: `${k.trend > 0 ? '▲' : '▼'} ${Math.round(Math.abs(k.trend) * 100)}` });
  }
  box.createDiv({ cls: 'sb-skill-card-why', text: `${whyOf(k)}. ${k.onTarget} of ${market.jobs.length} jobs for you ask for it.` });

  const quotes = market.jobs.filter(j => j.skills.includes(k.id)).map(j => ({ j, line: evidence(j.text, k.id) })).filter(x => x.line).slice(0, 2);
  if (quotes.length) {
    box.createDiv({ cls: 'sb-skill-card-h', text: 'What the jobs say' });
    for (const { j, line } of quotes) {
      const q = box.createDiv({ cls: 'sb-skill-card-line is-link' });
      q.createDiv({ text: `“${line}”` });
      q.createDiv({ cls: 'sb-skill-card-from', text: `${j.company} · ${j.title}` });
      q.onclick = e => { e.stopPropagation(); window.open(j.url, '_blank'); };
    }
  }

  const asked = questionsFor(k.id, m.experiences, 3);
  if (asked.length) {
    box.createDiv({ cls: 'sb-skill-card-h', text: 'Asked in interviews' });
    for (const a of asked) {
      const q = box.createDiv({ cls: 'sb-skill-card-line' });
      q.createDiv({ text: a.q });
      q.createDiv({ cls: 'sb-skill-card-from', text: [a.from.company || a.from.title, a.round].filter(Boolean).join(' · ') });
    }
  }

  const others = k.topics.filter(t => topicKey(t) !== here);
  if (others.length) {
    box.createDiv({ cls: 'sb-skill-card-h', text: here ? 'Also taught in' : 'Taught in' });
    for (const t of others.slice(0, 4)) topicLine(box, m, t);
    if (others.length > 4) box.createDiv({ cls: 'sb-skill-card-from', text: `and ${others.length - 4} more` });
  } else if (!here) {
    box.createDiv({ cls: 'sb-skill-card-from', text: 'No note in this vault teaches it yet.' });
  }
  box.onclick = e => e.stopPropagation();
  return box;
}

function topicLine(el: HTMLElement, m: MarketService, t: TopicRef) {
  const row = el.createDiv({ cls: `sb-skill-card-topic${t.done ? ' is-done' : ''}` });
  row.createSpan({ cls: 'sb-skill-card-tick', text: t.done ? '✓' : '○' });
  row.createSpan({ cls: 'sb-skill-card-topic-t', text: t.heading === undefined ? t.text : `${t.text} · ${t.path.split('/').pop()!.replace(/\.md$/, '')}` });
  row.onclick = e => { e.stopPropagation(); void m.openTopic(t); };
}
