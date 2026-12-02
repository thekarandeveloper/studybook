// Naming something, where it is.
//
// A bookmark is kept by pointing at a line and pressing a button, and the words it is
// kept under are the first words of that line — which, for a drawing, reads as every
// label in it run together. So the moment it is kept, a small field opens over the thing
// itself with those words in it, ready to be replaced by what the reader would actually
// call it. Enter keeps the name, Escape leaves the one it had: nothing is lost by
// ignoring it, because the bookmark is already made.

export interface NameBox {
  close(): void;
}

export function askForName(host: HTMLElement, opts: {
  title: string;
  value: string;
  at: DOMRect | null;
  onName: (name: string) => void;
}): NameBox {
  const el = host.createDiv({ cls: 'sb-name' });
  el.createDiv({ cls: 'sb-name-t', text: opts.title });
  const input = el.createEl('input', { cls: 'sb-name-in', attr: { type: 'text', spellcheck: 'false' } });
  input.value = opts.value.slice(0, 120);
  el.createDiv({ cls: 'sb-name-h', text: 'Enter to keep it · Esc to leave the name as it is' });

  let done = false;
  const shut = () => {
    if (done) return;
    done = true;
    el.addClass('is-going');
    window.setTimeout(() => el.remove(), 160);
    activeDocument.removeEventListener('pointerdown', away, true);
  };
  const keep = () => {
    const name = input.value.trim();
    if (name && name !== opts.value.trim()) opts.onName(name);
    shut();
  };
  const away = (e: PointerEvent) => { if (!el.contains(e.target as Node)) shut(); };

  input.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); keep(); }
    if (e.key === 'Escape') { e.preventDefault(); shut(); }
  });
  input.addEventListener('blur', () => window.setTimeout(shut, 120));
  activeDocument.addEventListener('pointerdown', away, true);

  // Over the thing it names, held inside the view.
  const box = host.getBoundingClientRect();
  const w = el.offsetWidth || 280;
  const h = el.offsetHeight || 92;
  const r = opts.at;
  const x = r ? r.left - box.left + r.width / 2 - w / 2 : box.width / 2 - w / 2;
  const above = r ? r.top - box.top - h - 10 : box.height / 2 - h / 2;
  el.style.left = `${Math.round(Math.max(8, Math.min(box.width - w - 8, x)))}px`;
  el.style.top = `${Math.round(Math.max(8, above < 8 && r ? r.bottom - box.top + 10 : above))}px`;
  el.addClass('is-shown');
  window.setTimeout(() => { input.focus(); input.select(); }, 0);
  return { close: shut };
}
