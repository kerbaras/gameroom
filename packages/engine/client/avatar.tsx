import { memo, useMemo, useSyncExternalStore } from 'react';
import { CELL, X, animals, awayArt, character, clips, type Action, type Avatar, type Socket, type Sockets } from '../avatar';
import { item, itemClip, type Prop } from '../sprites';
import { cellCanvases, pixelPaths, useClipFrame } from './pixel-art';

/**
 * The square of the sprite cell the element is laid out by: the standing character, feet on its bottom edge. Art that
 * leaves it (tall ears, hats, raised arms, a jump) is drawn past the element's edges rather than cut off.
 */
const VIEW = 44;
const LEFT = (CELL - VIEW) / 2;
const TOP = CELL - VIEW - 9;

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

/** One frame's art and sockets, the art with the away marker when `away`. */
function frameOf(avatar: Avatar, action: Action, frame: number, away: boolean) {
  const { art, sockets } = character(avatar, action, frame);
  return { art: away ? awayArt(art) : art, sockets };
}

/** One frame as SVG paths in `VIEW` coordinates. */
export function paths(avatar: Avatar, action: Action, frame: number, away = false): Array<{ fill: string; d: string }> {
  return pixelPaths(frameOf(avatar, action, frame, away).art.pixels, LEFT, TOP);
}

/** Something a player holds or wears: a prop drawn on one of the avatar's sockets, moving with it. */
export interface Attachment {
  prop: Prop;
  /** Where it goes: `pawB` for one hand, `grip` for both, `chest` for wings, `crown` for above the head. */
  socket: Socket;
  /** Drawn behind the character instead of in front, as wings are. */
  behind?: boolean;
  /** Mirrored, for a character facing left. */
  flip?: boolean;
  /** An avatar colour index (`player.avatar.color`) for the props that carry one, as `PropSprite` takes. */
  color?: number;
}

function Attached({ at, attachment }: { at: Sockets; attachment: Attachment }) {
  const { prop, socket, flip, color = 0 } = attachment;
  const clip = useMemo(() => itemClip(prop), [prop]);
  const frame = useClipFrame(clip, true);
  const art = useMemo(() => pixelPaths(item(prop, frame, color).pixels, X, X), [prop, frame, color]);
  const [x, y] = at[socket];
  return (
    <g transform={`translate(${x - LEFT} ${y - TOP})${flip ? ' scale(-1 1)' : ''}`} data-prop={prop}>
      {art.map(({ fill, d }) => (
        <path key={fill} fill={fill} d={d} />
      ))}
    </g>
  );
}

/**
 * A player's avatar as crisp pixel art that scales to any size: give it a width or height in CSS.
 * `action` is one of the clips in `packages/engine/avatar` ("idle", "wave", "cheer", "runRight"…); with `play` it animates,
 * without it `frame` picks the pose. Its feet stand on the bottom edge, centred; ears, hats and jumps reach above the
 * top edge, so leave them room.
 *
 * `attach` puts props on the avatar's sockets. `onEvent` hears the clip's frame events while it plays ("stepL",
 * "land", "impact", "release"…, listed per clip in `packages/engine/avatar/motion.ts`) with that frame's sockets, in the
 * coordinates of `socketPosition`: the moment to start an effect.
 */
export const AvatarSprite = memo(function AvatarSprite({
  avatar,
  action = 'idle',
  play = false,
  frame = 0,
  attach,
  onEvent,
  label,
  className,
}: {
  avatar: Avatar;
  action?: Action;
  play?: boolean;
  frame?: number;
  attach?: Attachment[];
  onEvent?: (event: string, at: Sockets) => void;
  /** Read out instead of the animal's name; pass the player's name. */
  label?: string;
  className?: string;
}) {
  const { animal, color, outfit, accessory } = avatar;
  const clip: { loop: boolean; frames: { ms: number; event?: string }[] } = clips[action];
  // Everyone in a room has a colour of their own, so no two of them stand there breathing and blinking as one.
  const start = action === 'idle' ? (color * 3) % clip.frames.length : 0;
  const playing = useClipFrame(
    clip,
    play,
    (entered) => {
      const event = clip.frames[entered]!.event;
      if (event && onEvent) onEvent(event, character(avatar, action, entered).sockets);
    },
    undefined,
    start,
  );
  const shown = (play ? playing : frame) % clip.frames.length;
  const away = useSyncExternalStore(watchAway, () => awayColors.has(color));
  const [art, at] = useMemo(() => {
    const drawn = frameOf({ animal, color, outfit, accessory }, action, shown, away);
    return [pixelPaths(drawn.art.pixels, LEFT, TOP), drawn.sockets] as const;
  }, [animal, color, outfit, accessory, action, shown, away]);
  const attached = (behind: boolean) =>
    attach?.map((attachment) =>
      Boolean(attachment.behind) === behind ? (
        <Attached key={`${attachment.prop}.${attachment.socket}`} at={at} attachment={attachment} />
      ) : null,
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
      {attached(true)}
      {art.map(({ fill, d }) => (
        <path key={fill} fill={fill} d={d} />
      ))}
      {attached(false)}
    </svg>
  );
});

/**
 * Where a socket is inside an `AvatarSprite`, as fractions of its box from the top left corner. Feet are near 1 down;
 * a raised paw or a crown can be above 0.
 */
export const socketPosition = ([x, y]: readonly [number, number]): { x: number; y: number } => ({
  x: (x - LEFT) / VIEW,
  y: (y - TOP) / VIEW,
});

const canvas = cellCanvases();

/**
 * One frame of an avatar as a 72 × 72 canvas, for games that draw on a canvas: pass it to `drawImage` with
 * `imageSmoothingEnabled` off. The feet are at (36, 60). Frames are painted once and kept.
 */
export function avatarCanvas(avatar: Avatar, action: Action = 'idle', frame = 0): HTMLCanvasElement {
  const away = awayColors.has(avatar.color);
  const key = `${avatar.animal}.${avatar.color}.${avatar.outfit}.${avatar.accessory}.${action}.${frame}${away ? '.away' : ''}`;
  return canvas(key, () => frameOf(avatar, action, frame, away).art.bytes());
}
