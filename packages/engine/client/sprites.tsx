import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { CELL } from '../avatar';
import { effect, effectClips, item, itemClip, type Cue, type Effect, type Item, type Prop } from '../sprites';
import { cellCanvases, pixelPaths, useClipFrame } from './pixel-art';

/**
 * The square of the sprite cell an effect, prop or cue is laid out by, centred on its pivot. It is the square an
 * `AvatarSprite` is laid out by too, so a sprite given the size of the avatar next to it has pixels of the same size.
 * Props and cues fit inside it; effects spread past its edges, up to half as far again.
 */
const VIEW = 44;
const EDGE = (CELL - VIEW) / 2;

function Cell({ pixels, className, label, kind }: { pixels: Uint32Array; className?: string; label?: string; kind: string }) {
  const art = useMemo(() => pixelPaths(pixels, EDGE, EDGE), [pixels]);
  return (
    <svg
      className={className ? `sprite ${className}` : 'sprite'}
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      shapeRendering="crispEdges"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-sprite={kind}
    >
      {art.map(({ fill, d }) => (
        <path key={fill} fill={fill} d={d} />
      ))}
    </svg>
  );
}

/**
 * An effect from the kit ("dust", "splash", "burst", "confetti"…, the list is `effects` in `packages/engine/sprites`), centred
 * on its box: give it a width or height in CSS. A one-shot plays once, calls `onDone` and draws nothing after; a
 * looping one ("stun", "sleep", "shield", "portal", "boost", "star") plays until it is unmounted. With reduced motion
 * a one-shot is skipped.
 */
export const EffectSprite = memo(function EffectSprite({ name, onDone, className }: { name: Effect; onDone?: () => void; className?: string }) {
  const [done, setDone] = useState(false);
  const frame = useClipFrame(effectClips[name], true, undefined, () => {
    setDone(true);
    onDone?.();
  });
  const pixels = useMemo(() => effect(name, frame).pixels, [name, frame]);
  return done ? null : <Cell pixels={pixels} className={className} kind={name} />;
});

function ItemSprite({ name, play, frame, color, label, className }: { name: Item; play: boolean; frame: number; color: number; label?: string; className?: string }) {
  const clip = useMemo(() => itemClip(name), [name]);
  const playing = useClipFrame(clip, play);
  const shown = (play ? playing : frame) % clip.frames.length;
  const pixels = useMemo(() => item(name, shown, color).pixels, [name, shown, color]);
  return <Cell pixels={pixels} className={className} label={label} kind={name} />;
}

/**
 * A prop from the kit ("coin", "trophy", "flag", "stoplight"…, the list is `props` in `packages/engine/sprites`), centred on
 * its box: give it a width or height in CSS. With `play` it bobs, spins or blinks on its own eight frames; without it
 * `frame` picks one. `color` is an avatar colour index (`player.avatar.color`) for the props that carry one: the soda
 * and potion labels, the ball, balloon and gift.
 */
export const PropSprite = memo(function PropSprite({
  name,
  play = false,
  frame = 0,
  color = 0,
  label,
  className,
}: {
  name: Prop;
  play?: boolean;
  frame?: number;
  color?: number;
  /** Read out; leave it off for decoration. */
  label?: string;
  className?: string;
}) {
  return <ItemSprite name={name} play={play} frame={frame} color={color} label={label} className={className} />;
});

/**
 * A phone gesture, acted out: "tap", "hold", "doubleTap", "swipeUp"/"Down"/"Left"/"Right", "shake", "tilt" (side to side),
 * "tiltY" (back and forward), "blow", "punch", "block". Put it on a game's pad next to the words that say what the gesture does; it is decoration and
 * is not read out.
 */
export const CueSprite = memo(function CueSprite({ name, className }: { name: Cue; className?: string }) {
  return <ItemSprite name={name} play frame={0} color={0} className={className} />;
});

/** An effect that is playing, as kept by `useEffects`. `id` is its React key. */
export interface LiveEffect<At> {
  id: number;
  name: Effect;
  at: At;
}

/**
 * The effects playing right now, for a game that starts them from events. `start(name, at)` adds one, with whatever
 * the game needs to place it; render each as `<EffectSprite key={id} name={name} onDone={() => end(id)} />`.
 */
export function useEffects<At = undefined>(): { live: LiveEffect<At>[]; start: (name: Effect, at: At) => void; end: (id: number) => void } {
  const [live, setLive] = useState<LiveEffect<At>[]>([]);
  const next = useRef(0);
  const start = useCallback((name: Effect, at: At) => {
    const id = next.current++;
    setLive((list) => [...list, { id, name, at }]);
  }, []);
  const end = useCallback((id: number) => setLive((list) => list.filter((one) => one.id !== id)), []);
  return { live, start, end };
}

const canvas = cellCanvases();

/**
 * One frame of an effect as a 72 × 72 canvas, for games that draw on a canvas: pass it to `drawImage` with
 * `imageSmoothingEnabled` off. The pivot is at (36, 36). `effectClips[name]` and `frameAt` give the frame for a time.
 */
export const effectCanvas = (name: Effect, frame: number): HTMLCanvasElement =>
  canvas(`fx.${name}.${frame}`, () => effect(name, frame).bytes());

/** One frame (0 to 7) of a prop or cue as a 72 × 72 canvas, pivot at (36, 36). `color` is an avatar colour index. */
export const itemCanvas = (name: Item, frame = 0, color = 0): HTMLCanvasElement =>
  canvas(`item.${name}.${frame}.${color}`, () => item(name, frame, color).bytes());
