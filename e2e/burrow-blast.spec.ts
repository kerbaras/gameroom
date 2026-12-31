import { expect, type Browser, type Page } from '@playwright/test';
import { PHONE, buttonCount, chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 2 } },
  { name: 'Bob', avatar: { animal: 3, color: 2, outfit: 4, accessory: 0 } },
];
const look = ({ animal, color, outfit, accessory }: (typeof CAST)[number]['avatar']) =>
  `${animal}.${color}.${outfit}.${accessory}`;

test('Burrow Blast: each player is the character they built, on the TV', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const phones = [];
  for (const { name, avatar } of CAST) {
    const context = await browser.newContext(PHONE);
    await context.addInitScript((built) => localStorage.setItem('gameroom.avatar', JSON.stringify(built)), avatar);
    const phone = await context.newPage();
    await phone.goto(joinUrl);
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).tap();
    phones.push(phone);
  }
  await expectSeats(tv, ['Ann', 'Bob']);

  await chooseGame(phones[0]!, 'Burrow Blast');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'burrow-blast');

  for (const [i, { name, avatar }] of CAST.entries()) {
    const onTv = tv.getByTestId('bb-mole').nth(i).locator('.avatar');
    await expect(onTv).toHaveAttribute('data-avatar', look(avatar));
    await expect(onTv).toHaveAccessibleName(name);
    // Drawn at character size on the hill, not stretched over the scene.
    const box = (await onTv.boundingBox())!;
    expect(box.width).toBeGreaterThan(60);
    expect(box.width).toBeLessThan(120);
    await expect(tv.locator('.bb__chip').nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look(avatar));
    // Each seat fights with its own weapon from the sprite kit.
    await expect(tv.getByTestId('bb-mole').nth(i).getByTestId('bb-gear')).toHaveAttribute('data-gear', ['rocketPod', 'cherryBomb'][i]!);
    expect(await buttonCount(phones[i]!)).toBeLessThanOrEqual(2);
  }
});

async function startMatch(browser: Browser) {
  const { tv, joinUrl } = await openTv(browser);
  const phones = [await openPhone(browser, joinUrl, 'Ann'), await openPhone(browser, joinUrl, 'Bob')];
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(phones[0]!, 'Burrow Blast');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'burrow-blast');
  return { tv, phones };
}

/** Puts a finger on the middle of the phone. `to` moves it (dx, dy) px from there, y up, and `lift` takes it off. */
async function touch(phone: Page) {
  const pad = phone.locator((await aims(phone)) ? '[data-testid=gesture]' : '.controller');
  const box = (await pad.boundingBox())!;
  const pointer = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
  const from = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  let at = from;
  await pad.dispatchEvent('pointerdown', { ...pointer, ...from });
  return {
    async to(dx: number, dy: number) {
      at = { clientX: from.clientX + dx, clientY: from.clientY - dy };
      await pad.dispatchEvent('pointermove', { ...pointer, ...at });
    },
    lift: () => pad.dispatchEvent('pointerup', { ...pointer, ...at }),
  };
}

/** The phone has the aim control only while it is its player's turn. */
const aims = async (phone: Page) => (await phone.getByTestId('gesture').count()) > 0;

/** The phone whose turn it is once a turn is open, or null once the match is over. */
async function aimer(tv: Page, phones: Page[]): Promise<Page | null> {
  let found: Page | null | undefined;
  await expect
    .poll(async () => {
      if (await tv.getByTestId('results').isVisible()) found = null;
      else for (const phone of phones) if (await aims(phone)) found = phone;
      return found !== undefined;
    }, { timeout: 20_000 })
    .toBe(true);
  return found!;
}

test('Burrow Blast: one drag aims on the TV and letting go throws', async ({ browser }) => {
  const { tv, phones } = await startMatch(browser);
  const phone = (await aimer(tv, phones))!;
  const waiting = phones.find((p) => p !== phone)!;
  /** Where the far end of the barrel on the TV is from its player, in whole world units, y up. */
  const barrel = () =>
    tv
      .locator('.bb__aim')
      .last()
      .evaluate((dot) => {
        const box = (dot as SVGRectElement).getBBox();
        return [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)] as [number, number];
      })
      .then(([x, y]) => ({ x, y: -y }));

  // The phone is one surface with one line on it: nothing to read, and no button but the host's End game.
  for (const p of phones) {
    await expect(p.locator('.controller')).toHaveText(p === phone ? 'Drag, let go!' : 'Watch the TV');
    expect(await buttonCount(p)).toBe(p === phones[0] ? 1 : 0);
  }

  // A thumb that only taps throws nothing, and neither does the player whose turn it is not.
  await (await touch(phone)).lift();
  const idle = await touch(waiting);
  await idle.to(60, 120);
  await idle.lift();
  await expect(tv.getByTestId('bb-shot')).toHaveCount(0);
  expect(await aims(phone)).toBe(true);

  // The barrel on the TV follows the finger while it is down: flat to the right, then straight up.
  const finger = await touch(phone);
  await finger.to(150, 0);
  await expect.poll(barrel).toMatchObject({ x: expect.any(Number), y: 8 });
  const flat = await barrel();
  expect(flat.x).toBeGreaterThan(20);
  await finger.to(0, 150);
  await expect.poll(barrel).toEqual({ x: 0, y: flat.x + flat.y });
  await expect(tv.getByTestId('bb-shot')).toHaveCount(0);

  // What flies is the thrower's own projectile from the sprite kit.
  await finger.lift();
  await expect(tv.getByTestId('bb-shot')).toHaveAttribute('data-gear', phone === phones[0] ? 'rocketPod' : 'cherryBomb');
  await expect(phone.getByTestId('gesture')).toHaveCount(0);
});

test('Burrow Blast: a whole match is played with drags alone', async ({ browser }) => {
  test.setTimeout(90_000);
  const { tv, phones } = await startMatch(browser);
  // Each short drag straight up drops the turnip back on its thrower, so the match ends in a few turns.
  for (let turn = await aimer(tv, phones); turn; turn = await aimer(tv, phones)) {
    const finger = await touch(turn);
    await finger.to(0, 30);
    await finger.lift();
    await expect(turn.getByTestId('gesture')).toHaveCount(0);
  }
  await expect(tv.getByTestId('result')).toHaveCount(2);
});

/** Where the run leaves its pictures of the TV, when asked for them. */
const SHOTS = process.env.LEVEL_SHOTS;
const shot = async (tv: Page, name: string) => {
  if (SHOTS) await tv.screenshot({ path: `${SHOTS}/${name}.png` });
};

for (const [ups, level] of ['Hills', 'Islands', 'Canyon'].entries()) {
  test(`Burrow Blast: ${level} is fought from the TV's menu to the results`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { tv, joinUrl } = await openTv(browser);
    const names = ['Ann', 'Bob', 'Cy', 'Dee'];
    const phones: Page[] = [];
    for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
    await expectSeats(tv, names);
    await chooseGame(phones[0]!, 'Burrow Blast');
    for (let i = 0; i < ups; i++) await gesture(phones[0]!.getByTestId('gesture'), 'up');
    await expect(tv.locator('.home__tile--focus [data-testid="home-level"][aria-current="true"]')).toHaveText(level);
    const look = level.toLowerCase();
    await shot(tv, `${look}-picked`);
    await gesture(phones[0]!.getByTestId('gesture'));
    await expect(tv.getByTestId('launch-level')).toHaveText(level);
    await expect(tv.getByTestId('bb-scene')).toHaveAttribute('data-look', look);
    await expect(tv.getByTestId('bb-mole')).toHaveCount(4);

    let turns = 0;
    for (let turn = await aimer(tv, phones); turn; turn = await aimer(tv, phones)) {
      const finger = await touch(turn);
      // The first two lob one across the map; from then on everyone drops theirs on their own head, to be done sooner.
      const right = (await tv.locator('.bb__aim').last().evaluate((dot) => (dot as SVGRectElement).getBBox().x)) > 0;
      if (turns < 2) await finger.to(right ? 55 : -55, 125);
      else await finger.to(0, 30);
      await tv.waitForTimeout(250);
      if (turns < 2) await shot(tv, `${look}-aim-${turns}`);
      await finger.lift();
      if (turns < 2) {
        await expect(tv.getByTestId('bb-status')).toHaveText(/fires!$/);
        await tv.waitForTimeout(900);
        await shot(tv, `${look}-flight-${turns}`);
      }
      await expect(turn.getByTestId('gesture')).toHaveCount(0);
      await expect(tv.getByTestId('bb-status')).toHaveText(/[!.]$/, { timeout: 15_000 });
      if (turns < 6) {
        await expect.poll(async () => (await tv.getByTestId('bb-shot').count()) === 0, { timeout: 12_000 }).toBe(true);
        await tv.waitForTimeout(350);
        await shot(tv, `${look}-blast-${turns}`);
      }
      turns++;
    }
    await shot(tv, `${look}-results`);
    await expect(tv.getByTestId('result')).toHaveCount(4);
  });
}
