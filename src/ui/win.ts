// Which window a piece of the reader is in.
//
// The book can be opened in a floating window of its own, to read beside another app. That
// window is a different window from the one this code was loaded in, and anything that
// belongs to a window belongs to that one: how wide the screen is, where the pointer goes
// while something is being dragged, what the reader has selected, and whether the person
// has asked for less movement. Reaching for the bare `window` in there asks the main
// Obsidian window instead, which is the wrong size, hears no pointer and holds no
// selection.

/** The window an element is in, or the main one when there is no element. */
export function winOf(el: Element | null | undefined): Window {
  return (el as HTMLElement | null | undefined)?.win ?? activeWindow ?? window;
}

/** The document an element is in. */
export function docOf(el: Element | null | undefined): Document {
  return (el as HTMLElement | null | undefined)?.doc ?? activeDocument ?? document;
}

/** Whether the person has asked for as little movement as possible. */
export function stillness(el: Element | null | undefined): boolean {
  return winOf(el).matchMedia('(prefers-reduced-motion: reduce)').matches;
}
