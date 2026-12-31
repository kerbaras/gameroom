import { expect, type Browser, type Page } from '@playwright/test';
import { buttonCount, chooseGame, gesture, openPhone, openTv, test } from './harness';

const pointer = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 400 };
/** Does not wait for the surface: a light can change as the race ends, and the results screen has none to press. */
const thumb = (phone: Page, type: 'pointerdown' | 'pointerup') =>
  phone.getByTestId('gesture').evaluateAll(
    (surfaces, [type, init]) => surfaces.forEach((surface) => surface.dispatchEvent(new PointerEvent(type, init))),
    [type, pointer] as const,
  );

/**
 * How far, in pixels, anything drawn for a runner reaches out of its own lane on the TV, and the poses on show.
 * The avatar is measured by its painted pixels, which reach past the element's box.
 */
const lanes = (tv: Page) =>
  tv.locator('.ggf__lane').evaluateAll((els) => {
    let spill = 0;
    const poses: string[] = [];
    for (const lane of els) {
      const { top, bottom } = lane.getBoundingClientRect();
      const art = lane.querySelector<SVGSVGElement>('.avatar')!;
      const box = art.getBBox();
      const scale = art.getBoundingClientRect().height / art.viewBox.baseVal.height;
      const artTop = art.getBoundingClientRect().top + box.y * scale;
      const rects = [
        { top: artTop, bottom: artTop + box.height * scale },
        ...Array.from(lane.querySelectorAll('.ggf-ice, .ggf__oops'), (el) => el.getBoundingClientRect()),
      ];
      for (const r of rects) spill = Math.max(spill, top - r.top, r.bottom - bottom);
      poses.push(lane.querySelector('.ggf__runner')!.getAttribute('data-pose')!);
    }
    return { spill, poses };
  });

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};

const NAMES = ['Ann', 'Bob', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];
const POSES = ['caught', 'cheer', 'frozen', 'idle', 'run'];

/**
 * Plays Go Go Freeze on a 1080p TV until `done` says so, and reports the worst spill and every pose seen on the way.
 * Bob never lets go, so is caught on every red; everyone else stops on amber, so freezes.
 */
async function play(browser: Browser, count: number, done: (tv: Page, seen: Set<string>) => Promise<boolean> | boolean) {
  const { tv, joinUrl } = await openTv(browser);
  await tv.setViewportSize({ width: 1920, height: 1080 });
  const phones: Page[] = [];
  for (const name of NAMES.slice(0, count)) phones.push(await openPhone(browser, joinUrl, name));
  const errors: string[] = [];
  for (const page of [tv, ...phones]) page.on('pageerror', (error) => errors.push(error.message));
  const [ann, bob] = phones as [Page, Page];
  await expect(tv.getByTestId('seat')).toHaveCount(count);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Go Go Freeze');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.locator('.ggf__lane')).toHaveCount(count);
  // Each runner is the character that player built on their phone.
  for (const [i, look] of looks.entries()) await expect(tv.locator('.ggf__lane').nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  for (const phone of phones) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
  // The light is the kit's stoplight.
  await expect(tv.locator('.ggf__signal [data-sprite="stoplight"]')).toBeVisible();

  const seen = new Set<string>();
  let worst = 0;
  let last = 'red';
  while (!(await done(tv, seen))) {
    // A sample every tenth of a second catches every pose without starving the tests running beside this one.
    await tv.waitForTimeout(100);
    const light = await tv.locator('.ggf').getAttribute('data-light', { timeout: 500 }).catch(() => null);
    if (!light) continue;
    if (light !== last) {
      last = light;
      const moves = light === 'green' ? phones : light === 'amber' ? phones.filter((phone) => phone !== bob) : [];
      await Promise.all(
        moves.map(async (phone) => {
          // Lifting first frees a thumb that was down when its runner was caught.
          await thumb(phone, 'pointerup');
          if (light === 'green') await thumb(phone, 'pointerdown');
        }),
      );
    }
    const now = await lanes(tv).catch(() => null);
    if (!now) continue;
    worst = Math.max(worst, now.spill);
    for (const pose of now.poses) seen.add(pose);
  }
  return { tv, worst, seen, errors };
}

// One at a time: eight phones and a 1080p TV are a heavy room to run beside another like it.
test.describe.configure({ mode: 'serial' });

test('Go Go Freeze: eight runners each stay inside their own lane on a 1080p TV, through to the results', async ({ browser }) => {
  test.setTimeout(120_000);
  const { tv, worst, seen, errors } = await play(browser, 8, (tv) => tv.getByTestId('results').isVisible());
  expect(errors).toEqual([]);
  expect(worst).toBeLessThanOrEqual(0.5);
  expect([...seen].sort()).toEqual(POSES);
  await expect(tv.getByTestId('result')).toHaveCount(8);
});

for (const count of [2, 5]) {
  test(`Go Go Freeze: ${count} runners stay inside their own lanes while idle, running, frozen and caught`, async ({ browser }) => {
    test.setTimeout(60_000);
    const { worst, errors } = await play(browser, count, (_tv, seen) => POSES.every((pose) => pose === 'cheer' || seen.has(pose)));
    expect(errors).toEqual([]);
    expect(worst).toBeLessThanOrEqual(0.5);
  });
}

for (const [swipesUp, level, sky, goal] of [[0, 'classic', 'dusk', 100], [1, 'quick-lights', 'sundown', 100], [2, 'fake-out', 'night', 130]] as const) {
  test(`Go Go Freeze: ${level} is raced from the level the host picked, with the same hold to run`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { tv, joinUrl } = await openTv(browser);
    const phones: Page[] = [];
    for (const name of NAMES.slice(0, 4)) phones.push(await openPhone(browser, joinUrl, name));
    const [ann, bob] = phones as [Page, Page];
    await expect(tv.getByTestId('seat')).toHaveCount(4);
    await chooseGame(ann, 'Go Go Freeze');
    for (let i = 0; i < swipesUp; i++) await gesture(ann.getByTestId('gesture'), 'up');
    if (swipesUp === 2) await shot(tv, 'go-go-freeze-pick');
    await gesture(ann.getByTestId('gesture'));
    const stage = tv.locator('.ggf');
    await expect(stage).toHaveAttribute('data-sky', sky);
    await expect(stage).toHaveAttribute('data-goal', String(goal));
    await expect(ann.getByTestId('gesture')).toHaveAccessibleName('Hold to run');

    // Bob never lets go; the rest stop on every amber, bluff or not.
    const lights: string[] = [];
    const shown = new Set<string>();
    let psych = false;
    for (let last = 'red'; !(await tv.getByTestId('results').isVisible()); ) {
      await tv.waitForTimeout(60);
      // Read together and without waiting: the stage is gone the moment the race ends.
      const [now] = await stage.evaluateAll((els) => els.map((el) => ({ light: el.getAttribute('data-light'), psych: el.hasAttribute('data-psych') })));
      const light = now?.light;
      if (!now || !light) continue;
      if (now.psych && !psych) {
        psych = true;
        expect(await tv.locator('.ggf__headline').allTextContents()).toEqual(['Psych! Go go!']);
        await shot(tv, `go-go-freeze-${level}-psych`);
      }
      if (light === last) continue;
      last = light;
      lights.push(light);
      const moves = light === 'green' ? phones : light === 'amber' ? phones.filter((phone) => phone !== bob) : [];
      await Promise.all(
        moves.map(async (phone) => {
          await thumb(phone, 'pointerup');
          if (light === 'green') await thumb(phone, 'pointerdown');
        }),
      );
      const nth = lights.filter((seen) => seen === light).length;
      // The second of each light, mid race: runners spread out, one caught.
      if (nth === 2 && !shown.has(light)) {
        shown.add(light);
        await tv.waitForTimeout(light === 'red' ? 900 : 350);
        await shot(tv, `go-go-freeze-${level}-${light}`);
      }
    }
    // Only Fake Out bluffs: an amber that goes back to green without a red between.
    const bluffs = lights.filter((light, i) => light === 'amber' && lights[i + 1] === 'green').length;
    if (level === 'fake-out') expect(bluffs).toBeGreaterThan(0);
    else expect(bluffs).toBe(0);
    expect(psych).toBe(level === 'fake-out');
    await expect(tv.getByTestId('result')).toHaveCount(4);
  });
}
