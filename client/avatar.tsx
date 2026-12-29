import { memo, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CELL, animals, awayArt, character, clips, type Action, type Avatar } from '../shared/avatar';

/**
 * The square of the sprite cell the element is laid out by: the standing character, feet on its bottom edge. Art that
 * leaves it (tall ears, hats, raised arms, a jump) is drawn past the element's edges rather than cut off.
 */
const VIEW = 44;
const LEFT = (CELL - VIEW) / 2;
const TOP = CELL - VIEW - 9;

const rgb = (packed: number) => `rgb(${packed & 255},${(packed >> 8) & 255},${(packed >> 16) & 255})`;

/** Avatar colours of the players whose phones are away. No two players in a room share a colour. */
let awayColors: ReadonlySet<number> = new Set();
const awayWatchers = new Set<() => void>();
const watchAway = (watcher: () => void) => {
  awayWatchers.add(watcher);
  return () => void awayWatchers.delete(watcher);
};

/**
 * The console's call, not a game's: names the players whose phones are away while a game runs. Every avatar drawn
 * for them, by `AvatarSprite` or `avatarCanvas`, then carries the away marker.
 */
export function showAway(avatars: Avatar[]): void {
  const next = new Set(avatars.map((avatar) => avatar.color));
  if (next.size === awayColors.size && [...next].every((color) => awayColors.has(color))) return;
  awayColors = next;
  for (const watcher of awayWatchers) watcher();
}

function frameArt(avatar: Avatar, action: Action, frame: number, away: boolean) {
  const { art } = character(avatar, action, frame);
  return away ? awayArt(art) : art;
}

/** One frame as SVG paths in `VIEW` coordinates: a path per colour, a run of pixels per sub-path. */
export function paths(avatar: Avatar, action: Action, frame: number, away = false): Array<{ fill: string; d: string }> {
  const { pixels } = frameArt(avatar, action, frame, away);
  const byColor = new Map<number, string>();
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; ) {
      const color = pixels[y * CELL + x]!;
      let end = x + 1;
      while (end < CELL && pixels[y * CELL + end] === color) end++;
      if (color) byColor.set(color, `${byColor.get(color) ?? ''}M${x - LEFT} ${y - TOP}h${end - x}v1H${x - LEFT}Z`);
      x = end;
    }
  }
  return Array.from(byColor, ([color, d]) => ({ fill: rgb(color), d }));
}

/** The frame of `action` showing now: it advances on the clip's own timing while `play` is set. */
function useFrame(action: Action, play: boolean): number {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    setFrame(0);
    if (!play || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { frames, loop } = clips[action];
    let at = 0;
    let timer: number;
    const next = () => {
      at += 1;
      if (at === frames.length) {
        if (!loop) return;
        at = 0;
      }
      setFrame(at);
      timer = window.setTimeout(next, frames[at]!.ms);
    };
    timer = window.setTimeout(next, frames[0]!.ms);
    return () => window.clearTimeout(timer);
  }, [action, play]);
  return frame;
}

/**
 * A player's avatar as crisp pixel art that scales to any size: give it a width or height in CSS.
 * `action` is one of the clips in `shared/avatar` ("idle", "wave", "cheer", "runRight"…); with `play` it animates,
 * without it `frame` picks the pose. Its feet stand on the bottom edge, centred; ears, hats and jumps reach above the
 * top edge, so leave them room.
 */
export const AvatarSprite = memo(function AvatarSprite({
  avatar,
  action = 'idle',
  play = false,
  frame = 0,
  label,
  className,
}: {
  avatar: Avatar;
  action?: Action;
  play?: boolean;
  frame?: number;
  /** Read out instead of the animal's name; pass the player's name. */
  label?: string;
  className?: string;
}) {
  const playing = useFrame(action, play);
  const shown = (play ? playing : frame) % clips[action].frames.length;
  const { animal, color, outfit, accessory } = avatar;
  const away = useSyncExternalStore(watchAway, () => awayColors.has(color));
  const art = useMemo(
    () => paths({ animal, color, outfit, accessory }, action, shown, away),
    [animal, color, outfit, accessory, action, shown, away],
  );
  return (
    <svg
      className={className ? `avatar ${className}` : 'avatar'}
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={label ?? animals[animal]}
      data-avatar={`${animal}.${color}.${outfit}.${accessory}`}
      data-away={away || undefined}
    >
      {art.map(({ fill, d }) => (
        <path key={fill} fill={fill} d={d} />
      ))}
    </svg>
  );
});

const canvases = new Map<string, HTMLCanvasElement>();

/**
 * One frame of an avatar as a 72 × 72 canvas, for games that draw on a canvas: pass it to `drawImage` with
 * `imageSmoothingEnabled` off. The feet are at (36, 60). Frames are painted once and kept.
 */
export function avatarCanvas(avatar: Avatar, action: Action = 'idle', frame = 0): HTMLCanvasElement {
  const away = awayColors.has(avatar.color);
  const key = `${avatar.animal}.${avatar.color}.${avatar.outfit}.${avatar.accessory}.${action}.${frame}${away ? '.away' : ''}`;
  let canvas = canvases.get(key);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = CELL;
    const art = frameArt(avatar, action, frame, away);
    canvas.getContext('2d')!.putImageData(new ImageData(art.bytes(), CELL, CELL), 0, 0);
    canvases.set(key, canvas);
  }
  return canvas;
}
