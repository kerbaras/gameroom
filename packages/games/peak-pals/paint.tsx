import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useClipFrame } from '@tapup/engine/client/pixel-art';
import { FIXTURE, FIXTURES, LIFE_CELL, fixtureClip, lifeClip, lifeRow, type Fixture, type Life } from './kit';

const ART = import.meta.glob<string>('./art/*.png', { eager: true, import: 'default' });
export type Sheet = 'terrain' | 'fixtures' | 'life' | `backdrop_${'morning' | 'sunset' | 'night' | 'winter'}`;

const loading = new Map<Sheet, Promise<HTMLImageElement>>();
const loaded = new Map<Sheet, HTMLImageElement>();
function load(sheet: Sheet): Promise<HTMLImageElement> {
  let pending = loading.get(sheet);
  if (!pending) {
    pending = new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        loaded.set(sheet, image);
        resolve(image);
      };
      image.onerror = reject;
      image.src = ART[`./art/${sheet}.png`]!;
    });
    loading.set(sheet, pending);
  }
  return pending;
}

/** The sheets, once they have all arrived. */
function useSheets(names: readonly Sheet[]): Record<string, HTMLImageElement> | null {
  const ready = () => names.every((name) => loaded.has(name));
  const [, arrived] = useState(0);
  useEffect(() => {
    let live = true;
    if (!ready()) void Promise.all(names.map(load)).then(() => live && arrived((n) => n + 1));
    return () => {
      live = false;
    };
  }, [names.join()]);
  return ready() ? Object.fromEntries(names.map((name) => [name, loaded.get(name)!])) : null;
}

/** Kit pixels are painted this many canvas pixels across, so the TV scales whole pixels and every one stays square. */
const ZOOM = 3;

/**
 * A canvas of `width` × `height` kit pixels that `paint` draws on with the sheets it names. It is painted again when
 * `version` changes.
 */
export function Painted({
  width,
  height,
  sheets,
  paint,
  version,
  ...rest
}: {
  width: number;
  height: number;
  sheets: readonly Sheet[];
  paint: (ctx: CanvasRenderingContext2D, sheets: Record<string, HTMLImageElement>) => void;
  version: string | number;
  className?: string;
  style?: CSSProperties;
  'data-testid'?: string;
  'data-open'?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const images = useSheets(sheets);
  const painter = useRef(paint);
  painter.current = paint;
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !images) return;
    ctx.setTransform(ZOOM, 0, 0, ZOOM, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, width, height);
    painter.current(ctx, images);
  }, [images, version, width, height]);
  return <canvas ref={canvas} width={width * ZOOM} height={height * ZOOM} aria-hidden {...rest} />;
}

/** Draws one frame of a fixture with its foot at (`x`, `y`). */
export function drawFixture(ctx: CanvasRenderingContext2D, sheet: HTMLImageElement, name: Fixture, frame: number, x: number, y: number, scale = 1) {
  const { w, h } = FIXTURE;
  ctx.drawImage(sheet, (frame % FIXTURE.frames) * w, FIXTURES.indexOf(name) * h, w, h, Math.round(x - FIXTURE.x * scale), Math.round(y - FIXTURE.y * scale), w * scale, h * scale);
}

const FIXTURE_SHEETS = ['fixtures'] as const;
const LIFE_SHEETS = ['life'] as const;

/** A fixture from the kit, in its own cell: the CSS that places it puts the cell's foot (half way across, 5/6 down) on the spot. `frame` holds it still. */
export function FixtureSprite({ name, frame, ...rest }: { name: Fixture; frame?: number; className?: string; style?: CSSProperties; 'data-testid'?: string; 'data-open'?: boolean }) {
  const playing = useClipFrame(fixtureClip, frame === undefined);
  const shown = frame ?? playing;
  return (
    <Painted width={FIXTURE.w} height={FIXTURE.h} sheets={FIXTURE_SHEETS} version={`${name}.${shown}`} paint={(ctx, { fixtures }) => drawFixture(ctx, fixtures!, name, shown, FIXTURE.x, FIXTURE.y)} {...rest} />
  );
}

/** A creature or obstacle from the kit, playing its clip in its own cell: its foot is half way across and 5/6 down. */
export function LifeSprite({ name, ...rest }: { name: Life; className?: string; style?: CSSProperties }) {
  const clip = useRef(lifeClip(name)).current;
  const frame = useClipFrame(clip, true);
  const { w, h } = LIFE_CELL;
  return <Painted width={w} height={h} sheets={LIFE_SHEETS} version={`${name}.${frame}`} paint={(ctx, { life }) => ctx.drawImage(life!, frame * w, lifeRow(name) * h, w, h, 0, 0, w, h)} {...rest} />;
}
