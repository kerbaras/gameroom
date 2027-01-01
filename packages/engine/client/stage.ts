import { useEffect, useRef, type RefObject } from "react";
import * as pixi from "pixi.js";
import type {
  Container,
  RenderTexture,
  Renderer,
  Sprite,
  Texture,
  TextureSource,
} from "pixi.js";

export type { Texture };

/** What paints a stage: the graphics chip through WebGL, or Canvas 2D where WebGL is missing or runs in software. */
export type StageRenderer = "webgl" | "canvas";

/**
 * TEMPORARY: whether the address asks, with `?stage=legacy`, for the drawing a game had before the stage, kept only
 * until the stage has been judged on a real TV.
 */
export function stageLegacyAsked(search: string = location.search): boolean {
  return new URLSearchParams(search).get("stage") === "legacy";
}

/**
 * The renderer the address asks for, to compare the two on one device: `?stage=webgl` uses WebGL even in software,
 * `?stage=canvas` never uses it. Without it the stage picks WebGL only where a graphics chip runs it.
 */
export function stageRendererAsked(search: string): StageRenderer | undefined {
  const asked = new URLSearchParams(search).get("stage");
  return asked === "webgl" || asked === "canvas" ? asked : undefined;
}

/** How many frames a painted texture nobody drew is kept: ten seconds at sixty a second. */
const KEEP_FRAMES = 600;

/**
 * Things made once and used on many frames, each under a key. `sweep` ends the ones no frame has asked for in a
 * while, so a scene can key them by whatever changes (a text, a size, a colour) without the cache growing for ever.
 */
export function keptWhileUsed<T>(end: (value: T) => void, keep = KEEP_FRAMES) {
  const kept = new Map<string, { value: T; used: number }>();
  let frame = 0;
  return {
    get(key: string, make: () => T): T {
      let entry = kept.get(key);
      if (!entry) kept.set(key, (entry = { value: make(), used: frame }));
      entry.used = frame;
      return entry.value;
    },
    /** Call once a frame. */
    sweep() {
      frame += 1;
      if (frame % keep) return;
      for (const [key, entry] of kept) {
        if (frame - entry.used <= keep) continue;
        end(entry.value);
        kept.delete(key);
      }
    },
    clear() {
      for (const entry of kept.values()) end(entry.value);
      kept.clear();
    },
    get size() {
      return kept.size;
    },
  };
}

/** How one `put` differs from a plain picture: all optional. */
export interface Put {
  /** Turns the picture about the point it is put at, in radians. */
  rotate?: number;
  /** Where the picture's corner sits from the point it is put at, before it turns. */
  ox?: number;
  oy?: number;
  /** Multiplies the picture's colours: `0xffffff` leaves them. */
  tint?: number;
  alpha?: number;
  /**
   * Shows only what falls inside this box of the screen, as [x, y, w, h] in CSS pixels: for a cut that moves every
   * frame. Not for a picture that is turned or mirrored.
   */
  clip?: readonly [x: number, y: number, w: number, h: number];
  /** `erase` removes what the layer holds under the picture, by the picture's own alpha: see `Stage.layer`. */
  blend?: "erase";
}

export interface TextStyle {
  /** The height of the letters, in CSS pixels. */
  size: number;
  fill: string;
  align?: "center" | "left";
  alpha?: number;
  /** The outline's colour, and its width as a share of `size`. */
  ink?: string;
  outline?: number;
  font?: string;
}

/**
 * A full screen picture a game draws every frame, painted by the TV's graphics chip. A scene draws it in order, back
 * to front, the way it would a Canvas 2D context: every call between two frames puts one picture on the screen, in
 * CSS pixels from the stage's top left corner. The pictures themselves (textures) are made once and kept.
 */
export interface Stage {
  readonly renderer: StageRenderer;
  /** The stage's size in CSS pixels, as of this frame. */
  readonly width: number;
  readonly height: number;
  /** Puts `texture` in the box `w` by `h` whose corner is at (x, y). A negative `w` mirrors it. */
  put(
    texture: Texture,
    x: number,
    y: number,
    w: number,
    h: number,
    how?: Put,
  ): void;
  /** A box of one colour. */
  fill(
    color: number,
    x: number,
    y: number,
    w: number,
    h: number,
    how?: Omit<Put, "tint">,
  ): void;
  /** A straight line `width` thick. */
  line(
    color: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    width: number,
    alpha?: number,
  ): void;
  /** Outlined text, its middle (or its left end) at (x, y). */
  text(text: string, x: number, y: number, style: TextStyle): void;
  /** A loaded image, or a cached canvas, as a texture: `pixelated` keeps pixel art's hard edges. */
  image(
    source: HTMLImageElement | HTMLCanvasElement,
    pixelated?: boolean,
  ): Texture;
  /** Says a canvas already given to `image` was painted again, so the screen shows its new picture. */
  repainted(source: HTMLCanvasElement): void;
  /** The part of a pixel art sheet at (x, y), `w` by `h` of its own pixels. */
  part(
    sheet: HTMLImageElement | HTMLCanvasElement,
    x: number,
    y: number,
    w: number,
    h: number,
  ): Texture;
  /**
   * Everything `draw` puts is composed off screen, then put over the stage as one picture, `alpha` strong. Inside it
   * a put with `blend: 'erase'` cuts a hole through what the layer holds so far and nothing else: overlapping holes
   * in a sheet of darkness, say.
   * `scale` is how fine the layer is against the stage, 1 when left out: a soft shade loses nothing at 0.5 and costs
   * a quarter of the pixels. What is put inside is placed in CSS pixels whatever the scale.
   */
  layer(draw: () => void, alpha?: number, scale?: number): void;
  /**
   * A texture `w` by `h` CSS pixels, painted once with Canvas 2D and kept under `key` while frames keep asking for
   * it: for gradients, curves and anything else drawn rather than loaded. Put what it depends on in the key.
   */
  baked(
    key: string,
    w: number,
    h: number,
    paint: (g: CanvasRenderingContext2D) => void,
  ): Texture;
}

export interface StageOptions {
  /** The colour behind everything, as CSS. */
  background?: string;
  /** Overrides the choice of renderer: see `stageRendererAsked`. */
  renderer?: StageRenderer;
  /**
   * Draws a picture of this many pixels whatever the screen's size, for pixel art laid out small: the browser scales
   * it up with hard edges, which costs far less than filling the whole screen. The game's CSS says how it fits
   * (`object-fit` on the host's `canvas`).
   */
  size?: { width: number; height: number };
}

const FONT =
  'Lilita, "Arial Rounded MT Bold", ui-rounded, system-ui, sans-serif';
const INK = "#1b0d3c";

/** WebGL drawn by the processor, which is slower than Canvas 2D: what such a browser calls its graphics chip. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/** True when the name a browser gives its graphics chip is a real one: unnamed counts, a TV may not tell. */
export function isGraphicsChip(name: string | undefined): boolean {
  return !SOFTWARE.test(name ?? "");
}

/** True when WebGL here is drawn by a graphics chip, so it is worth taking over Canvas 2D. */
function hasGraphicsChip(): boolean {
  const gl = document
    .createElement("canvas")
    .getContext("webgl", { failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = info
    ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
    : gl.getParameter(gl.RENDERER);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return isGraphicsChip(typeof name === "string" ? name : undefined);
}

/** A `Stage` and what runs it: `frame` draws one frame, `destroy` gives everything back. */
export interface RunningStage {
  stage: Stage;
  frame(draw: () => void | false): void;
  destroy(): void;
}

/**
 * PixiJS keeps one batch shader for the whole page, written for as many textures as the first renderer takes in a
 * batch, while each renderer fills its batches up to its own limit. A WebGL stage that follows a canvas stage (which
 * says 16) would draw every texture past the shader's count as another one, so the shader is written anew for it.
 */
function shareBatchShader(maxTextures: number): void {
  const batcher = new pixi.DefaultBatcher({ maxTextures });
  batcher._updateMaxTextures(maxTextures);
  batcher.destroy();
}

/**
 * Starts a stage filling `host`, on a canvas of its own. PixiJS comes with this module, so it is downloaded with the
 * first game that draws on a stage, as part of that game's own loading, and by nothing else.
 */
export async function createStage(
  host: HTMLElement,
  options: StageOptions = {},
): Promise<RunningStage> {
  const asked = options.renderer ?? stageRendererAsked(location.search);
  const { size } = options;
  const resolution = size ? 1 : window.devicePixelRatio || 1;
  let width = size?.width ?? Math.max(1, host.clientWidth);
  let height = size?.height ?? Math.max(1, host.clientHeight);
  const start = async (renderer: Renderer) => {
    const canvas = document.createElement("canvas");
    canvas.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;display:block" +
      (size ? ";image-rendering:pixelated" : "");
    await renderer.init({
      // The stage draws sprites only, which need none of what PixiJS would fetch here (events, filters, masks).
      skipExtensionImports: true,
      canvas,
      width,
      height,
      resolution,
      autoDensity: false,
      antialias: false,
      background: options.background ?? "#000000",
      powerPreference: "high-performance",
    });
    return renderer;
  };
  // Both renderers are imported with this module, not fetched by PixiJS when one is picked: see `createStage`.
  const wanted = asked ?? (hasGraphicsChip() ? "webgl" : "canvas");
  // A TV that offers WebGL and then cannot start it still gets its game, on the canvas renderer.
  const renderer =
    wanted === "webgl" && pixi.isWebGLSupported()
      ? await start(new pixi.WebGLRenderer()).catch(() =>
          start(new pixi.CanvasRenderer()),
        )
      : await start(new pixi.CanvasRenderer());
  const canvas = renderer.canvas as HTMLCanvasElement;
  host.append(canvas);
  const kind: StageRenderer =
    renderer.type === pixi.RendererType.CANVAS ? "canvas" : "webgl";
  if (kind === "webgl") shareBatchShader(renderer.limits.maxBatchableTextures);

  /** Somewhere sprites are put: the screen, or a layer composed off screen into `target`. */
  interface Surface {
    container: Container;
    pool: Sprite[];
    used: number;
    target?: RenderTexture;
  }
  const surface = (target?: RenderTexture): Surface => ({
    container: new pixi.Container(),
    pool: [],
    used: 0,
    target,
  });
  const hideUnused = ({ pool, used }: Surface) => {
    for (let i = used; i < pool.length && pool[i]!.visible; i++)
      pool[i]!.visible = false;
  };
  const screen = surface();
  let on = screen;
  const layers: Surface[] = [];
  let layersUsed = 0;
  /** Textures for clipped puts, cut afresh every frame. */
  const cuts: Texture[] = [];
  let cutsUsed = 0;

  const sources = new Set<TextureSource>();
  const own = <S extends TextureSource>(source: S): S => {
    sources.add(source);
    return source;
  };
  const endTexture = (texture: Texture) => {
    sources.delete(texture.source);
    texture.destroy(true);
  };
  const painted = keptWhileUsed<Texture>(endTexture);
  const loaded = new WeakMap<HTMLImageElement | HTMLCanvasElement, Texture>();
  const parts = new WeakMap<
    HTMLImageElement | HTMLCanvasElement,
    Map<string, Texture>
  >();
  const probe = document.createElement("canvas").getContext("2d")!;
  // Text painted before the display font arrived is in the wrong letters: paint it again.
  const onFonts = () => painted.clear();
  document.fonts.addEventListener("loadingdone", onFonts);

  const stage: Stage = {
    renderer: kind,
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    put(texture, x, y, w, h, how) {
      let ox = how?.ox ?? 0;
      let oy = how?.oy ?? 0;
      if (how?.clip) {
        const [cx, cy, cw, ch] = how.clip;
        const left = Math.max(x + ox, cx);
        const top = Math.max(y + oy, cy);
        const right = Math.min(x + ox + w, cx + cw);
        const bottom = Math.min(y + oy + h, cy + ch);
        if (right <= left || bottom <= top) return;
        let cut = cuts[cutsUsed];
        // A frame of its own: without one, `update` gives the texture its whole source back.
        if (!cut)
          cuts.push(
            (cut = new pixi.Texture({
              frame: new pixi.Rectangle(),
              dynamic: true,
            })),
          );
        cutsUsed += 1;
        const from = texture.frame;
        cut.source = texture.source;
        cut.frame.x = from.x + ((left - x - ox) / w) * from.width;
        cut.frame.y = from.y + ((top - y - oy) / h) * from.height;
        cut.frame.width = ((right - left) / w) * from.width;
        cut.frame.height = ((bottom - top) / h) * from.height;
        cut.update();
        texture = cut;
        [x, y, w, h, ox, oy] = [left, top, right - left, bottom - top, 0, 0];
      }
      let sprite = on.pool[on.used];
      if (!sprite) {
        sprite = new pixi.Sprite();
        on.pool.push(sprite);
        on.container.addChild(sprite);
      }
      on.used += 1;
      const sx = w / texture.width;
      const sy = h / texture.height;
      sprite.texture = texture;
      sprite.visible = true;
      sprite.position.set(x, y);
      sprite.scale.set(sx, sy);
      sprite.rotation = how?.rotate ?? 0;
      sprite.pivot.set(-ox / sx, -oy / sy);
      sprite.tint = how?.tint ?? 0xffffff;
      sprite.alpha = how?.alpha ?? 1;
      sprite.blendMode = how?.blend ?? "normal";
    },
    fill(color, x, y, w, h, how) {
      stage.put(pixi.Texture.WHITE, x, y, w, h, { ...how, tint: color });
    },
    line(color, x1, y1, x2, y2, lineWidth, alpha) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      stage.put(pixi.Texture.WHITE, x1, y1, Math.hypot(dx, dy), lineWidth, {
        tint: color,
        alpha,
        rotate: Math.atan2(dy, dx),
        oy: -lineWidth / 2,
      });
    },
    text(
      text,
      x,
      y,
      {
        size,
        fill,
        align = "center",
        alpha,
        ink = INK,
        outline = 0.36,
        font = FONT,
      },
    ) {
      const pad = size * 0.4;
      const face = `${size}px ${font}`;
      const texture = painted.get(
        `text:${text}|${face}|${fill}|${ink}|${outline}`,
        () => {
          probe.font = face;
          return bake(
            probe.measureText(text).width + pad * 2,
            size * 1.6,
            (g) => {
              g.font = face;
              g.textAlign = "left";
              g.textBaseline = "middle";
              g.lineJoin = "round";
              g.lineWidth = size * outline;
              g.strokeStyle = ink;
              g.strokeText(text, pad, size * 0.8);
              g.fillStyle = fill;
              g.fillText(text, pad, size * 0.8);
            },
          );
        },
      );
      stage.put(
        texture,
        align === "center" ? x - texture.width / 2 : x - pad,
        y - texture.height / 2,
        texture.width,
        texture.height,
        { alpha },
      );
    },
    image(source, pixelated = false) {
      let texture = loaded.get(source);
      if (!texture) {
        const scaleMode = pixelated ? "nearest" : "linear";
        const made =
          source instanceof HTMLCanvasElement
            ? new pixi.CanvasSource({ resource: source, scaleMode })
            : new pixi.ImageSource({ resource: source, scaleMode });
        texture = new pixi.Texture({ source: own(made) });
        loaded.set(source, texture);
      }
      return texture;
    },
    repainted(source) {
      loaded.get(source)?.source.update();
    },
    layer(draw, alpha, scale = 1) {
      let layer = layers[layersUsed];
      if (!layer)
        layers.push(
          (layer = surface(
            pixi.RenderTexture.create({
              width,
              height,
              resolution: resolution * scale,
            }),
          )),
        );
      layersUsed += 1;
      layer.target!.resize(width, height, resolution * scale);
      const under = on;
      on = layer;
      layer.used = 0;
      draw();
      hideUnused(layer);
      on = under;
      stage.put(layer.target!, 0, 0, width, height, { alpha });
    },
    part(sheet, x, y, w, h) {
      let cut = parts.get(sheet);
      if (!cut) parts.set(sheet, (cut = new Map()));
      const key = `${x},${y},${w},${h}`;
      let texture = cut.get(key);
      if (!texture) {
        texture = new pixi.Texture({
          source: stage.image(sheet, true).source,
          frame: new pixi.Rectangle(x, y, w, h),
        });
        cut.set(key, texture);
      }
      return texture;
    },
    baked(key, w, h, paint) {
      return painted.get(`baked:${key}`, () => bake(w, h, paint));
    },
  };

  /** A texture `w` by `h` CSS pixels, painted at the screen's own resolution. */
  function bake(
    w: number,
    h: number,
    paint: (g: CanvasRenderingContext2D) => void,
  ): Texture {
    const sheet = document.createElement("canvas");
    sheet.width = Math.max(1, Math.ceil(w * resolution));
    sheet.height = Math.max(1, Math.ceil(h * resolution));
    // The source is made before the painting: it sets the canvas's size itself, and that wipes a canvas.
    const source = own(new pixi.CanvasSource({ resource: sheet, resolution }));
    const g = sheet.getContext("2d")!;
    g.scale(resolution, resolution);
    paint(g);
    return new pixi.Texture({ source });
  }

  return {
    stage,
    frame(draw) {
      const w = size?.width ?? Math.max(1, host.clientWidth);
      const h = size?.height ?? Math.max(1, host.clientHeight);
      const resized = w !== width || h !== height;
      if (resized) {
        width = w;
        height = h;
        renderer.resize(w, h);
      }
      screen.used = 0;
      layersUsed = 0;
      cutsUsed = 0;
      if (draw() === false) {
        // Resizing wiped the canvas: the last frame's pictures are shown again until the scene draws anew.
        if (resized) renderer.render(screen.container);
        return;
      }
      hideUnused(screen);
      // A layer inside a layer was started after it and is composed before it.
      for (let i = layersUsed - 1; i >= 0; i--) {
        const { container, target } = layers[i]!;
        renderer.render({ container, target, clearColor: [0, 0, 0, 0] });
        // Pixi's canvas renderer remembers one blend for all its canvases: a layer left on `erase` would erase its own
        // next frame.
        if (kind === "canvas")
          (target!.source.resource as HTMLCanvasElement).getContext(
            "2d",
          )!.globalCompositeOperation = "source-over";
      }
      renderer.render(screen.container);
      painted.sweep();
    },
    destroy() {
      document.fonts.removeEventListener("loadingdone", onFonts);
      for (const { container, target } of [screen, ...layers]) {
        container.destroy({ children: true });
        target?.destroy(true);
      }
      for (const cut of cuts) cut.destroy();
      for (const source of sources) source.destroy();
      sources.clear();
      renderer.destroy(true);
    },
  };
}

/**
 * Runs a stage in the element the returned ref is put on, for as long as it is mounted. `scene` is called once, when
 * the stage is ready, and returns what draws a frame: read the newest props there through a ref. A frame that would
 * look like the last one can return `false` before putting anything, and the screen keeps what it shows. The element
 * gets `data-renderer` once the stage draws, saying which renderer it got.
 */
export function useStage<T extends HTMLElement = HTMLDivElement>(
  scene: (stage: Stage) => () => void | false,
  options?: StageOptions,
): RefObject<T | null> {
  const host = useRef<T>(null);
  const first = useRef({ scene, options });
  useEffect(() => {
    const el = host.current!;
    let running: RunningStage | undefined;
    let frame = 0;
    let gone = false;
    createStage(el, first.current.options).then((made) => {
      if (gone) return made.destroy();
      running = made;
      el.dataset.renderer = made.stage.renderer;
      const draw = first.current.scene(made.stage);
      frame = requestAnimationFrame(function next() {
        made.frame(draw);
        frame = requestAnimationFrame(next);
      });
    }, console.error);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      running?.destroy();
      delete el.dataset.renderer;
    };
  }, []);
  return host;
}
