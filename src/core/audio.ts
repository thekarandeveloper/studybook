// A spoken note.
//
// Some things are faster said than written: why this line matters, what the lecturer said
// about it, a question to come back to. So a sticky note can hold a recording as well as
// words, kept as a file in the plugin's own folder and pointed at from the note.
//
// Nothing here records anything: it picks the format this machine can record and play,
// says where the file goes, and reads a clock. The recording itself is in the browser's
// MediaRecorder, which only the view can reach.

/** A recording pinned to a highlight. */
export interface Spoken {
  /** Its path in the vault, under the plugin's own folder. */
  file: string;
  /** How long it runs, in seconds, so the card can say so without loading it. */
  seconds: number;
  made: number;
}

/** The formats worth recording in, best first: Opus where it exists, AAC on Apple. */
const FORMATS: Array<{ mime: string; ext: string }> = [
  { mime: 'audio/webm;codecs=opus', ext: 'webm' },
  { mime: 'audio/webm', ext: 'webm' },
  { mime: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' },
  { mime: 'audio/mp4', ext: 'm4a' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
];

/**
 * The first format this machine will record, asked of whatever says whether it can.
 * Nothing when none of them are supported, and then there is no recording to offer.
 */
export function pickFormat(supported: (mime: string) => boolean): { mime: string; ext: string } | null {
  return FORMATS.find(f => supported(f.mime)) || null;
}

/** Where a recording lives: beside the plugin's data, named after the note it belongs to. */
export function spokenPath(id: string, ext: string, dir = '.studybook/audio'): string {
  const safe = id.replace(/[^A-Za-z0-9_-]/g, '') || 'note';
  return `${dir}/${safe}.${ext}`;
}

/** Seconds as a clock: 0:07, 1:30, 12:05. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const mins = Math.floor(whole / 60);
  return `${mins}:${String(whole % 60).padStart(2, '0')}`;
}

/** A recording this long is almost certainly a mistake: a tap, or a silence. */
export function tooShort(seconds: number): boolean {
  return seconds < 0.4;
}
