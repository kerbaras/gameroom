import { expect, test, type Page } from '@playwright/test';
import { buttonCount, chooseGame, gesture, openPhone, openTv } from './harness';

const pointer = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 400 };
const thumb = (phone: Page, type: 'pointerdown' | 'pointerup') => phone.getByTestId('gesture').dispatchEvent(type, pointer);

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

const NAMES = ['Ann', 'Bob', 'Cy', 'Dee', 'Eli', 'Fay', 'Gus', 'Hal'];

for (const count of [2, 5, 8]) {
  test(`Go Go Freeze: ${count} runners each stay inside their own lane on a 1080p TV, through to the results`, async ({ browser }) => {
    test.setTimeout(120_000);
    const { tv, joinUrl } = await openTv(browser);
    await tv.setViewportSize({ width: 1920, height: 1080 });
    const phones: Page[] = [];
    for (const name of NAMES.slice(0, count)) phones.push(await openPhone(browser, joinUrl, name));
    const [ann, bob, cy] = phones as [Page, Page, Page | undefined];
    await expect(tv.getByTestId('seat')).toHaveCount(count);
    const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((els) => els.map((el) => el.getAttribute('data-avatar')));

    await chooseGame(ann, 'Go Go Freeze');
    await gesture(ann.getByTestId('gesture'));
    await expect(tv.locator('.ggf__lane')).toHaveCount(count);
    // Each runner is the character that player built on their phone.
    for (const [i, look] of looks.entries()) await expect(tv.locator('.ggf__lane').nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look!);
    for (const phone of phones) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);

    // Cy, when playing, never moves, so freezes on every red; Bob never lets go, so is caught on every red; the rest stop on amber.
    const runners = phones.filter((phone) => phone !== cy);
    const seen = new Set<string>();
    let worst = 0;
    let last = 'red';
    const results = tv.getByTestId('results');
    while (!(await results.isVisible())) {
      const light = await tv.locator('.ggf').getAttribute('data-light', { timeout: 500 }).catch(() => null);
      if (!light) continue;
      if (light !== last) {
        last = light;
        const moves = light === 'green' ? runners : light === 'amber' ? runners.filter((phone) => phone !== bob) : [];
        await Promise.all(
          moves.map(async (phone) => {
            // Lifting first frees a thumb that was down when its runner was caught.
            await thumb(phone, 'pointerup').catch(() => {});
            if (light === 'green') await thumb(phone, 'pointerdown').catch(() => {});
          }),
        );
      }
      const now = await lanes(tv).catch(() => null);
      if (!now) continue;
      worst = Math.max(worst, now.spill);
      for (const pose of now.poses) seen.add(pose);
    }
    expect(worst).toBeLessThanOrEqual(0.5);
    expect([...seen].sort()).toEqual(['caught', 'cheer', 'frozen', 'idle', 'run']);
    await expect(tv.getByTestId('result')).toHaveCount(count);
  });
}
