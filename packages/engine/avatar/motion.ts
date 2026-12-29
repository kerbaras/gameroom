// All coordinates are native pixels. y runs down from the ground. Hand and
// foot pairs are screen left, then screen right, relative to the pelvis.
export type Pair = [number, number, number, number];
export type Face =
  | "open"
  | "blink"
  | "happy"
  | "focus"
  | "gasp"
  | "ouch"
  | "sad"
  | "sleep"
  | "puff"
  | "grin"
  | "wink"
  | "dizzy";
export type Pose = {
  x: number;
  rise: number;
  dip: number;
  lean: number;
  look: number;
  turn: number;
  ear: number;
  tail: number;
  hands: Pair;
  feet: Pair;
  face: Face;
  back: boolean;
  flip: boolean;
  seated: boolean;
};
const base: Pose = {
  x: 0,
  rise: 0,
  dip: 0,
  lean: 0,
  look: 0,
  turn: 0,
  ear: 0,
  tail: 0,
  hands: [-11, -8, 11, -8],
  feet: [-7, 0, 7, 0],
  face: "open",
  back: false,
  flip: false,
  seated: false,
};
export type Key = { ms: number; pose: Pose; event?: string };
type PartialPose = Partial<Pose>;
function k(ms: number, p: PartialPose = {}, event?: string): Key {
  return { ms, pose: { ...base, ...p }, ...(event ? { event } : {}) };
}
const up: Pair = [-16, -19, 16, -19],
  spread: Pair = [-17, -13, 17, -13],
  tuck: Pair = [-6, -10, 6, -10],
  brace: Pair = [-10, -13, 10, -13],
  ball: Pair = [6, -10, 16, -10];
const jumpFeet: Pair = [-10, -3, 10, -2],
  split: Pair = [-12, -4, 11, -1],
  sit: Pair = [-8, 0, 8, 0];
const prep: PartialPose = {
  dip: 4,
  ear: -2,
  lean: -1,
  hands: [-14, -6, 14, -6],
  face: "focus",
  tail: 3,
};
const lift: PartialPose = {
  rise: 3,
  dip: -1,
  hands: spread,
  ear: -3,
  tail: -3,
  feet: [-6, -1, 6, 0],
};
const peak: PartialPose = {
  rise: 9,
  hands: up,
  feet: jumpFeet,
  face: "grin",
  ear: 1,
  tail: 2,
};
const drop: PartialPose = {
  rise: 4,
  hands: [-16, -22, 16, -22],
  feet: [-9, 0, 9, 0],
  face: "gasp",
  ear: 2,
  tail: 3,
};
const land: PartialPose = {
  dip: 5,
  ear: -4,
  hands: [-15, -5, 15, -5],
  feet: [-9, 0, 9, 0],
  face: "blink",
  tail: -3,
};
const recoil: PartialPose = {
  x: -2,
  dip: 1,
  lean: -3,
  ear: 2,
  hands: brace,
  face: "ouch",
  tail: 3,
};
const sprint: PartialPose = { turn: 1, lean: 3, look: 1, face: "focus" };
const guard: PartialPose = {
  hands: [-6, -14, 5, -13],
  feet: [-9, 0, 9, 0],
  face: "focus",
  dip: 2,
};
const doze: PartialPose = {
  dip: 5,
  seated: true,
  feet: sit,
  hands: [-9, -6, 9, -6],
  ear: -2,
  face: "sleep",
};
const grasp: PartialPose = { hands: ball, turn: 1, lean: 1, look: 1 };
const lean: PartialPose = {
  turn: 1,
  look: 1,
  lean: 2,
  hands: [-12, -8, 14, -10],
};
const glide: PartialPose = {
  ...lean,
  hands: [-17, -11, 16, -14],
  feet: [-11, -5, 4, -3],
  tail: 2,
};
const chain = (...frames: Key[]) => ({ frames, loop: false });
const cycle = (...frames: Key[]) => ({ frames, loop: true });
function mirrored(clip: ReturnType<typeof chain>) {
  return {
    ...clip,
    frames: clip.frames.map((f) => ({ ...f, pose: { ...f.pose, flip: true } })),
  };
}
function gait(front: boolean, walk: boolean, back = false, carry = false) {
  // contact, compression, passing, extension, then the opposite foot leads.
  const frames: Key[] = [];
  for (let i = 0; i < 8; i++) {
    const u = i % 4,
      phase = i < 4 ? 1 : -1,
      dir = back ? -phase : phase;
    let hands: Pair, feet: Pair;
    if (front) {
      const reach = (walk ? [1, 1, 0, -1] : [3, 2, 0, -2])[u]! * dir;
      const high = (walk ? [2, 0, 2, 3] : [3, 1, 4, 5])[u]!;
      const foot = dir > 0 ? 1 : 0;
      hands = [-11 + reach, -10 - reach * 2, 11 + reach, -10 + reach * 2];
      feet = [-7 - reach, foot ? -high : 0, 7 - reach, foot ? 0 : -high];
    } else {
      const stride = walk ? [6, 3, 0, 4][u]! : [11, 7, 2, 10][u]!;
      const far = phase === 1;
      const end = walk ? [0, -1, -3, -2][u]! : [0, -1, -6, -2][u]!;
      const trail = walk ? [-2, 0, 0, 0][u]! : [-4, 0, 0, -4][u]!;
      feet = [-stride - 2, far ? trail : end, stride + 1, far ? end : trail];
      const drive = (far ? [1, 0.7, 0.25, 0] : [0, 0.3, 0.75, 1])[u]!;
      hands = walk
        ? [
            -14 + Math.round(8 * drive),
            -10,
            8 + Math.round(5 * drive),
            -9 - Math.round(3 * drive),
          ]
        : [
            -17 + Math.round(14 * drive),
            -11 - Math.round(1 * drive),
            10 + Math.round(7 * drive),
            -8 - Math.round(6 * drive),
          ];
    }
    frames.push(
      k(
        walk ? [110, 90, 110, 110][u]! : [60, 60, 70, 65][u]!,
        {
          ...(front ? { back, lean: phase, look: 0 } : walk ? lean : sprint),
          hands: carry ? ball : hands,
          feet,
          ear: [2, -2, -3, 0][u]!,
          tail: [3, 1, -2, -1][u]! * phase,
          dip: (walk ? [0, 1, 0, -1] : [0, 2, 0, -1])[u]!,
          rise: (walk ? [0, 0, 0, 0] : [0, 0, 2, 3])[u]!,
        },
        u === 0 ? (i ? "stepR" : "stepL") : undefined,
      ),
    );
  }
  return cycle(...frames);
}
const idle = cycle(
  k(450),
  k(260, { tail: 2, ear: 1, hands: [-11, -9, 11, -9] }),
  k(320, { dip: -1, tail: 3, hands: [-12, -9, 12, -9] }),
  k(180, { dip: -1, ear: -1, tail: 2 }),
  k(490),
  k(95, { face: "blink", dip: 1, ear: -1, tail: -1 }),
  k(250, { ear: 1, tail: -2 }),
  k(410, { dip: -1, tail: 1 }),
  k(270, { ear: 2, tail: 3 }),
  k(160, { dip: -1, ear: 0, tail: 1 }),
);
const wave = chain(
  k(110, { dip: 1, lean: -1 }),
  k(85, { hands: [-11, -8, 16, -14], ear: -1 }),
  ...[17, 14, 18, 14, 18, 15].map((r, i) =>
    k(
      123,
      {
        hands: [-11, -8, r, i % 2 ? -23 : -20],
        lean: -1,
        ear: i % 2,
        face: i === 3 ? "wink" : "grin",
        tail: i % 2 ? 3 : 0,
      },
      i === 0 ? "hello" : undefined,
    ),
  ),
  k(105, { hands: [-11, -8, 16, -13], face: "happy" }),
  k(170),
);
const jump = chain(
  k(92, prep),
  k(64, lift, "takeoff"),
  k(85, { ...peak, rise: 7, ear: -2, face: "open" }),
  k(130, peak, "apex"),
  k(90, { ...peak, rise: 8, face: "happy", ear: 2 }),
  k(74, drop),
  k(86, land, "land"),
  k(79, { dip: -1, ear: -1 }),
  k(94),
);
const run = gait(false, false),
  walk = gait(false, true);
const punch = chain(
  k(82, { ...guard, lean: -2, turn: 1 }),
  k(49, { ...guard, x: -2, lean: -2, hands: [-7, -10, 7, -12], ear: -2 }),
  k(45, { ...sprint, x: 2, feet: [-11, 0, 8, 0], hands: [-6, -11, 19, -14] }),
  k(
    83,
    {
      ...sprint,
      x: 3,
      feet: [-12, 0, 10, 0],
      hands: [-6, -10, 23, -16],
      ear: -2,
      tail: -3,
    },
    "impact",
  ),
  k(63, { ...sprint, x: 2, hands: [-7, -11, 20, -15], tail: 1 }),
  k(78, { turn: 1, hands: brace, dip: 1, ear: 2 }),
  k(104),
);
const sidestep = chain(
  k(70, prep),
  k(60, { ...lift, lean: 2, turn: 1 }),
  k(
    105,
    {
      ...peak,
      x: 4,
      lean: 2,
      turn: 1,
      hands: [-15, -11, 18, -18],
      feet: split,
    },
    "apex",
  ),
  k(90, { ...drop, x: 5, lean: 1, turn: 1, hands: spread }),
  k(84, { ...land, x: 3 }, "land"),
  k(85),
);
const haul = gait(false, false, false, true);
const cheer = cycle(
  k(180, { hands: brace, face: "grin" }),
  k(120, { ...prep, face: "happy" }),
  k(95, { ...lift, face: "grin" }, "takeoff"),
  k(180, { ...peak, rise: 6, face: "happy" }, "apex"),
  k(96, { ...drop, rise: 2, face: "grin" }),
  k(91, { ...land, dip: 3 }, "land"),
  k(140, { hands: spread, face: "grin" }),
  k(230, { face: "happy", tail: 2 }),
);
// One-shots hold their final key. Follow-ups are explicit in the game state.
export const clips = {
  idle,
  wave,
  look: cycle(
    k(450),
    k(115, { face: "blink", dip: 1 }),
    k(520, { turn: 1, look: 1, lean: 1, tail: 2 }),
    k(170, { look: 1 }),
    k(145, { face: "blink", ear: -1, dip: 1 }),
    k(550, { turn: 1, look: 1, lean: 1, flip: true, ear: 1 }),
    k(150, { look: -1 }),
  ),
  ready: cycle(
    k(220, { ...guard, dip: 1, hands: brace }),
    k(160, { ...guard, hands: [-11, -11, 11, -11], ear: -1, tail: 2 }),
    k(240, { ...guard, dip: 3, ear: 1, tail: 3, hands: [-12, -10, 12, -10] }),
    k(190, { ...guard, hands: brace, tail: 1 }),
  ),
  sit: cycle(
    k(420, { ...doze, face: "open", ear: 0 }),
    k(310, { ...doze, face: "open", dip: 4, ear: 1, tail: 3 }),
    k(130, { ...doze, face: "blink", ear: 0 }),
    k(400, { ...doze, face: "happy", tail: -1, lean: 1 }),
  ),
  sleep: cycle(
    k(540, doze),
    k(390, { ...doze, dip: 4, tail: -1 }),
    k(600, { ...doze, dip: 3, ear: 0, tail: 1 }, "snore"),
    k(395, { ...doze, dip: 4, ear: -1, tail: 2 }),
  ),
  walkRight: walk,
  walkLeft: mirrored(walk),
  walkFront: gait(true, true),
  walkBack: gait(true, true, true),
  runRight: run,
  runLeft: mirrored(run),
  runFront: gait(true, false),
  runBack: gait(true, false, true),
  skid: chain(
    k(60, { ...sprint, hands: spread, feet: split }),
    k(
      90,
      { ...lean, lean: -3, hands: up, feet: [-4, 0, 14, 0], face: "gasp" },
      "brake",
    ),
    k(130, {
      ...lean,
      lean: -4,
      dip: 2,
      feet: [-4, 0, 14, 0],
      hands: spread,
      face: "ouch",
      ear: 2,
    }),
    k(97, { dip: 3, ear: -2, hands: brace }),
    k(120, lean),
  ),
  jump,
  hopRight: sidestep,
  hopLeft: mirrored(sidestep),
  fall: cycle(
    k(105, drop),
    k(108, { ...drop, hands: up, ear: 3, tail: 4 }),
    k(109, { ...drop, hands: [-17, -20, 17, -20], ear: 1, tail: 1 }),
    k(100, { ...drop, ear: 0, tail: 0, feet: jumpFeet }),
  ),
  crouch: chain(
    k(75),
    k(62, prep),
    k(88, land, "land"),
    k(120, { ...prep, dip: 3, hands: tuck, ear: -2 }),
  ),
  climb: cycle(
    ...Array.from({ length: 8 }, (_, i) => {
      const f = [0, 3, 5, 3, 0, -3, -5, -3][i]!;
      return k(
        100,
        {
          back: true,
          hands: [-13, -17 - f, 13, -17 + f],
          feet: [-8, -5 + f, 8, -5 - f],
          lean: Math.sign(f),
          ear: i % 2,
          dip: i % 2,
          tail: f * 0.6,
        },
        i % 4 === 2 ? "grip" : undefined,
      );
    }),
  ),
  swim: cycle(
    ...[0, 1, 2, 3, 4, 5].map((i) =>
      k(
        128,
        {
          ...glide,
          rise: [0, 2, 3, 2, 1, 0][i]!,
          hands: [
            [-12, -7, -2, -4, -11, -15][i]!,
            [-11, -8, -9, -14, -15, -14][i]!,
            [16, 13, 9, 8, 13, 17][i]!,
            [-11, -9, -9, -11, -14, -15][i]!,
          ],
          feet: i < 3 ? split : jumpFeet,
          ear: (i % 3) - 1,
          face: i === 3 ? "blink" : "open",
        },
        i === 1 ? "splash" : undefined,
      ),
    ),
  ),
  glide: cycle(
    k(235, glide),
    k(205, { ...glide, ear: 1, tail: 1, rise: 1 }),
    k(195, { ...glide, ear: -1, tail: -2, feet: split }),
    k(230, { ...glide, tail: 1, hands: spread }),
  ),
  flap: cycle(
    ...[0, 1, 2, 3, 4, 5].map((i) => {
      const h = [-19, -15, -10, -8, -12, -17][i]!;
      return k(
        72,
        {
          ...glide,
          hands: [-16, h, 16, h],
          rise: [0, 0, 1, 3, 3, 2][i]!,
          ear: (i % 3) - 2,
          tail: i - 2,
          face: i === 3 ? "grin" : "open",
        },
        i === 1 ? "beat" : undefined,
      );
    }),
  ),
  dive: cycle(
    k(130, { ...glide, face: "focus", ear: 2, tail: 4 }),
    k(125, { ...glide, face: "focus", ear: 3, hands: up, feet: split }),
    k(129, { ...glide, face: "focus", ear: 1, hands: spread, tail: 4 }),
    k(120, { ...glide, face: "focus", ear: 3, hands: [-17, -16, 16, -16] }),
  ),
  pickUp: chain(
    k(120, lean),
    k(87, { ...prep, turn: 1 }),
    k(120, { ...grasp, dip: 5, ear: -3, hands: [5, -4, 15, -4] }, "grab"),
    k(92, { ...grasp, dip: 2, hands: [5, -7, 15, -7] }),
    k(104, { ...grasp, dip: -1, ear: 2 }),
    k(155, grasp),
  ),
  carry: cycle(
    k(300, grasp),
    k(250, { ...grasp, dip: -1, hands: [6, -11, 16, -11], tail: 2 }),
    k(310, { ...grasp, tail: 1, ear: 1 }),
    k(120, { ...grasp, face: "blink", dip: 1 }),
  ),
  carryRun: haul,
  carryLeft: mirrored(haul),
  throw: chain(
    k(84, grasp),
    k(85, { turn: 1, lean: -2, hands: [-12, -16, 13, -8], face: "focus" }),
    k(98, {
      turn: 1,
      lean: -3,
      hands: [-15, -20, 15, -13],
      ear: -2,
      face: "focus",
    }),
    k(66, { ...sprint, hands: [-6, -13, 19, -20], feet: split }, "release"),
    k(115, { ...sprint, dip: 3, hands: [-9, -7, 19, -12], ear: -3 }),
    k(125, lean),
  ),
  punch,
  punchLeft: mirrored(punch),
  guard: cycle(
    k(120, guard, "guard"),
    k(145, { ...guard, ear: -1, tail: 1, lean: 1 }),
    k(180, { ...guard, dip: 1, hands: [-6, -15, 6, -15], tail: 2 }),
    k(135, { ...guard, ear: 1, tail: 1 }),
  ),
  block: chain(
    k(75, { hands: brace }),
    k(92, { ...guard, hands: [-4, -15, 4, -14] }, "guard"),
    k(80, { ...guard, face: "ouch", dip: 4, x: -1, ear: -3 }, "impact"),
    k(120, guard),
    k(70, { hands: brace, ear: 1 }),
    k(75),
  ),
  dodge: chain(
    k(60, prep),
    k(68, { x: -3, lean: -2, hands: spread }),
    k(
      99,
      {
        ...prep,
        lean: -3,
        x: -6,
        turn: 1,
        hands: [-13, -8, 14, -9],
        feet: [-7, 0, 12, 0],
      },
      "evade",
    ),
    k(85, { ...lean, x: -4, ear: -3 }),
    k(79, { x: -2 }),
    k(85),
  ),
  hit: chain(
    k(49, { ...recoil, face: "gasp" }, "impact"),
    k(81, { ...recoil, rise: 3, hands: up, feet: jumpFeet }),
    k(100, { ...recoil, x: -4, rise: 2, hands: spread }),
    k(82, { ...land, x: -2 }),
    k(99, { face: "sad", ear: -2 }),
    k(91),
  ),
  stun: cycle(
    ...[-2, -1, 1, 2, 1, -1].map((v, i) =>
      k(140, {
        dip: (i % 2) + 1,
        ear: -2,
        lean: v,
        face: "dizzy",
        hands: [-12, -7, 12, -7],
        tail: -v,
      }),
    ),
  ),
  down: chain(
    k(60, recoil),
    k(93, { ...recoil, rise: 2, hands: up }),
    k(100, { ...land, face: "dizzy" }, "land"),
    k(75, { ...doze, dip: 3, face: "dizzy" }),
    k(300, { ...doze, face: "dizzy", ear: -4, dip: 6 }),
  ),
  revive: chain(
    k(138, { ...doze, face: "dizzy", ear: -4, dip: 6 }),
    k(103, { ...doze, face: "blink" }),
    k(88, { ...prep, face: "gasp" }),
    k(95, lift),
    k(172, { ...peak, rise: 5 }, "heal"),
    k(84, { dip: 2, ear: -1 }),
    k(125, { face: "happy" }),
  ),
  shake: cycle(
    ...[-1, -3, -2, 1, 3, 2].map((v, i) =>
      k(
        59,
        {
          turn: 1,
          lean: v,
          x: Math.sign(v),
          dip: i % 3,
          ear: -v,
          tail: -v,
          face: i === 2 || i === 5 ? "ouch" : "focus",
          hands: [-7, -11 - v, 14, -11 + v],
          feet: [-9, 0, 9, 0],
        },
        i % 3 === 1 ? "shake" : undefined,
      ),
    ),
  ),
  inhale: chain(
    k(110, { hands: tuck }),
    k(100, { dip: 2, face: "blink" }),
    k(130, { hands: brace, dip: -1, face: "gasp" }),
    k(170, { hands: spread, dip: -2, face: "puff", ear: 2 }, "full"),
  ),
  blow: cycle(
    ...[0, 1, 2, 1, 0, -1].map((v, i) =>
      k(
        86,
        {
          ...lean,
          dip: v,
          lean: v + 1,
          ear: -v,
          tail: v,
          face: i === 2 ? "blink" : "puff",
          hands: [-8, -12, 13, -13 + v],
        },
        i === 1 ? "breath" : undefined,
      ),
    ),
  ),
  pop: chain(
    k(55, { ...guard, face: "puff" }),
    k(73, { ...lift, face: "gasp" }, "pop"),
    k(119, { ...peak, rise: 4, face: "gasp" }),
    k(92, { ...drop, rise: 2, face: "happy" }),
    k(76, land, "land"),
    k(110, { face: "grin", ear: 1 }),
  ),
  bowl: chain(
    k(66, { ...grasp, dip: 2, face: "focus" }),
    k(73, { ...sprint, lean: -1, hands: [-10, -10, 15, -7] }),
    k(
      75,
      { ...sprint, hands: [-15, -11, 17, -5], dip: 3, feet: [-11, -4, 7, 0] },
      "release",
    ),
    k(94, { ...sprint, hands: [-16, -15, 17, -21], feet: split, ear: -2 }),
    k(104, { ...lean, hands: [-12, -9, 14, -16] }),
    k(149, lean),
  ),
  freeze: chain(
    k(64, { hands: up, face: "gasp", ear: 2 }, "stop"),
    k(76, { ...land, face: "ouch" }),
    k(78, { hands: brace, ear: -2, face: "gasp" }),
    k(210, { face: "focus", hands: [-12, -7, 12, -7] }),
  ),
  nod: chain(
    k(90),
    k(92, { face: "happy", dip: 3, ear: -2 }),
    k(90, { dip: -1, face: "grin", ear: 1 }),
    k(109, { face: "happy", dip: 2 }),
    k(145),
  ),
  refuse: chain(
    k(95, { face: "sad" }),
    ...[1, -1, 1, -1].map((v) =>
      k(100, { turn: 1, lean: 1, flip: v < 0, face: "ouch", ear: -1 }),
    ),
    k(180, { face: "sad" }),
  ),
  cheer,
  dance: cycle(
    ...[-1, -2, -1, 0, 1, 2, 1, 0].map((v, i) =>
      k(
        130,
        {
          lean: v,
          x: v,
          dip: i % 2,
          ear: v,
          face: i % 4 ? "grin" : "happy",
          hands: [-14, -14 + 3 * v, 14, -14 - 3 * v],
          feet: [-8, Math.min(v * 2, 0), 8, Math.min(-v * 2, 0)],
          tail: -v,
        },
        i % 4 === 1 ? "beat" : undefined,
      ),
    ),
  ),
  win: cycle(
    k(130, prep),
    k(81, lift, "takeoff"),
    k(165, peak),
    k(
      121,
      {
        ...peak,
        rise: 7,
        face: "wink",
        hands: [-12, -9, 16, -22],
        feet: split,
      },
      "star",
    ),
    k(98, drop),
    k(102, land, "land"),
    k(156, { face: "happy", hands: brace }),
    k(590, { face: "grin", hands: [-11, -8, 16, -22], ear: 2, tail: 3 }),
    k(140, { face: "blink" }),
  ),
  lose: chain(
    k(310, { face: "gasp" }),
    k(140, { face: "blink", ear: -2 }),
    k(160, { dip: 2, ear: -3, face: "sad" }),
    k(120, { ...doze, dip: 4, face: "blink" }),
    k(410, { ...doze, face: "sad", ear: -4, tail: -3 }),
  ),
};
export type Action = keyof typeof clips;
export const actions = Object.keys(clips) as Action[];
export function duration(clip: { frames: { ms: number }[] }) {
  return clip.frames.reduce((n, k) => n + k.ms, 0);
}
export function frameAt(
  clip: { loop: boolean; frames: { ms: number }[] },
  ms: number,
) {
  ms = Math.max(0, ms);
  if (clip.loop) ms %= duration(clip);
  for (let i = 0; i < clip.frames.length; i++) {
    ms -= clip.frames[i]!.ms;
    if (ms < 0) return i;
  }
  return clip.frames.length - 1;
}
