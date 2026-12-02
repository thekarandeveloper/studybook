// Where a picture sits when it is opened full screen, and how big.
//
// Fit means the whole of it, at the largest size the room allows. The one exception is a
// picture so tall that showing all of it would shrink its words to nothing — a chapter
// map, a flowchart of forty boxes — which fills the width instead and is read downwards.
// That exception used to be a shape test (taller than three times its width), and it
// caught ordinary tall diagrams that fitted perfectly well, opening them at double size
// with their first box filling the screen. So it is a size test now: it is only taken
// when fitting the whole would leave the drawing at under half the size it was drawn at.

export interface Placed {
  scale: number;
  x: number;
  y: number;
}

export function fitPicture(nat: { w: number; h: number }, room: { w: number; h: number }, most = 2): Placed {
  // Room is left round the picture, and at the foot for the bar.
  const wide = (room.w - 96) / nat.w;
  const high = (room.h - 140) / nat.h;
  const whole = Math.max(0.02, Math.min(wide, high, most));
  // A short, wide picture fitted to the height is a sliver with the room empty above and
  // below it; a very tall one fitted to the width is unreadable.
  const sliver = nat.h * whole < room.h * 0.25;
  const unreadable = high < 0.5 && wide > high * 1.5;
  if (sliver || unreadable) {
    const scale = Math.max(0.02, Math.min(most, wide));
    return { scale, x: (room.w - nat.w * scale) / 2, y: 24 };
  }
  return {
    scale: whole,
    x: (room.w - nat.w * whole) / 2,
    y: Math.max(24, (room.h - 80 - nat.h * whole) / 2),
  };
}
