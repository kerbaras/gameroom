import { expect, type Browser, type Page } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

/** Saves what the TV shows under `EVIDENCE`, when that names a folder. */
const shot = async (tv: Page, name: string) => {
  if (process.env.EVIDENCE) await tv.screenshot({ path: `${process.env.EVIDENCE}/${name}.png` });
};

test('Boardwalk Bowl: a frame is not held for a phone that is gone', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, 'Boardwalk Bowl');
  await gesture(ann.getByTestId('gesture'));
  await expect(ann.getByText('Hold, swing, let go!')).toBeVisible({ timeout: 10_000 });

  // Bob's phone goes, and Ann bowls a strike: her frame is over.
  await bob.context().close();
  const pad = ann.getByTestId('gesture');
  const touch = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 195, clientY: 500 };
  await pad.dispatchEvent('pointerdown', touch);
  await ann.evaluate(async () => {
    for (let i = 0; i < 12; i++) {
      window.dispatchEvent(Object.assign(new Event('devicemotion'), { rotationRate: { alpha: 480, beta: 12, gamma: 0 } }));
      await new Promise((done) => setTimeout(done, 16));
    }
  });
  await pad.dispatchEvent('pointerup', touch);
  await expect(tv.getByTestId('bwl-lane').first().getByText('Strike!')).toBeVisible({ timeout: 8_000 });

  // The frame has 35 s on its clock; the next one starts well before that.
  await tv.waitForTimeout(8_000);
  await shot(tv, 'boardwalk-bowl');
  await expect(tv.getByText('Frame 2 of 5')).toBeVisible({ timeout: 2_000 });
});

test('Word Bomb: the bomb moves on from a holder whose phone is gone, who keeps their lives', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones = new Map<string, Page>();
  for (const name of ['Ann', 'Bob', 'Cleo']) phones.set(name, await openPhone(browser, joinUrl, name));
  await expectSeats(tv, ['Ann', 'Bob', 'Cleo']);
  await chooseGame(phones.get('Ann')!, 'Word Bomb');
  await gesture(phones.get('Ann')!.getByTestId('gesture'));

  const turn = tv.locator('[data-testid="wb-player"][data-pose="turn"] .wb__name');
  await expect(turn).toHaveCount(1, { timeout: 10_000 });
  const gone = await turn.innerText();
  await phones.get(gone)!.context().close();

  // The first fuse is 15 s; the bomb leaves a phone that is gone well before that, and takes no life.
  await tv.waitForTimeout(6_000);
  await shot(tv, 'word-bomb');
  await expect(turn).not.toHaveText(gone, { timeout: 2_000 });
  await expect(tv.getByTestId('wb-player').filter({ hasText: gone }).getByLabel('3 of 3 lives')).toBeVisible();
});

/** A TV with these players seated and `game` started by the first of them. */
async function start(browser: Browser, game: string, names: string[]) {
  const { tv, joinUrl } = await openTv(browser);
  const phones = new Map<string, Page>();
  for (const name of names) phones.set(name, await openPhone(browser, joinUrl, name));
  await expectSeats(tv, names);
  const host = phones.get(names[0]!)!;
  await chooseGame(host, game);
  await gesture(host.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toBeVisible({ timeout: 10_000 });
  return { tv, phones, phone: (name: string) => phones.get(name)! };
}

/** The phone goes, the way one does that is locked or out of signal: its seat stays. */
const drop = (phone: Page) => phone.context().close();
/** Long enough for a phone to count as gone, and far short of any of these games' clocks. */
const GONE_MS = 5_000;

test('Auction House: the bidding closes without a bidder whose phone is gone', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, phone } = await start(browser, 'Auction House', ['Ann', 'Bob', 'Cleo']);
  await expect(tv.getByText('Lot 1/6')).toBeVisible({ timeout: 20_000 });
  await drop(phone('Cleo'));
  for (const name of ['Ann', 'Bob']) {
    await gesture(phone(name).getByTestId('gesture'), 'up');
    await gesture(phone(name).getByTestId('gesture'), 'right');
  }
  // Bidding has 25 s on its clock.
  await tv.waitForTimeout(GONE_MS);
  await shot(tv, 'auction-house');
  await expect(tv.getByTestId('ah-result')).toBeVisible({ timeout: 2_000 });
  await expect(tv.getByTestId('ah-bidder')).toHaveCount(3);
});

test('Bluff It: the lies are shown without waiting for a phone that is gone', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, phone } = await start(browser, 'Bluff It', ['Ann', 'Bob', 'Cleo']);
  await expect(tv.getByTestId('bi-question')).toBeVisible({ timeout: 20_000 });
  await drop(phone('Cleo'));
  for (const name of ['Ann', 'Bob']) {
    await phone(name).getByTestId('controller-field').fill(`${name} fib`);
    await phone(name).getByRole('button', { name: 'Send' }).tap();
  }
  // Writing has 60 s on its clock.
  await tv.waitForTimeout(GONE_MS);
  await shot(tv, 'bluff-it');
  await expect(tv.getByTestId('bi-option')).toHaveCount(3, { timeout: 2_000 });
  await expect(tv.getByTestId('bi-seat')).toHaveCount(3);
});

test('Daydream: the story goes to the next storyteller when the first one has a phone that is gone', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, phone } = await start(browser, 'Daydream', ['Ann', 'Bob', 'Cleo']);
  const teller = tv.locator('.dd__player--teller .dd__plate span');
  await expect(tv.getByTestId('dd-sub')).toContainText('Choose a card', { timeout: 20_000 });
  const gone = await teller.innerText();
  await drop(phone(gone));
  // The storyteller has 90 s on their clock.
  await tv.waitForTimeout(GONE_MS);
  await shot(tv, 'daydream');
  await expect(teller).not.toHaveText(gone, { timeout: 2_000 });
  await expect(tv.getByTestId('dd-sub')).toContainText('Choose a card');
  await expect(tv.getByTestId('dd-player')).toHaveCount(3);
});

test('Hot Seat Polls: the vote closes without a voter whose phone is gone', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, phone } = await start(browser, 'Hot Seat Polls', ['Ann', 'Bob', 'Cleo']);
  await expect(tv.getByText('Round 1/6')).toBeVisible({ timeout: 20_000 });
  await drop(phone('Cleo'));
  for (const name of ['Ann', 'Bob']) await gesture(phone(name).getByTestId('gesture'), 'up');
  // Voting has 30 s on its clock.
  await tv.waitForTimeout(GONE_MS);
  await shot(tv, 'hot-seat-polls');
  await expect(tv.getByTestId('hs-verdict')).toBeVisible({ timeout: 2_000 });
  await expect(tv.getByTestId('hs-row')).toHaveCount(3);
});

test("Liar's Dice: the turn passes over a player whose phone is gone, who keeps their dice", async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, phone } = await start(browser, "Liar's Dice", ['Ann', 'Bob', 'Cleo']);
  const actor = tv.getByTestId('ld-turn').locator('.ld__actor');
  await expect(actor).toHaveText(/Ann|Bob|Cleo/, { timeout: 20_000 });
  const gone = (await actor.innerText()).trim();
  await drop(phone(gone));
  // A turn has 30 s on its clock, and then a bid is made for whoever let it run out.
  await tv.waitForTimeout(GONE_MS);
  await shot(tv, 'liars-dice');
  await expect(actor).not.toContainText(gone, { timeout: 2_000 });
  await expect(tv.getByTestId('ld-turn')).toContainText('opens the bidding');
  await expect(tv.getByTestId('ld-row')).toHaveCount(3);
});

test('Memory Match: the turn passes over a player whose phone is gone', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, phone } = await start(browser, 'Memory Match', ['Ann', 'Bob', 'Cleo']);
  const turn = tv.getByTestId('mm-status').locator('b');
  await expect(turn).toHaveText(/Ann|Bob|Cleo/, { timeout: 20_000 });
  const gone = (await turn.innerText()).trim();
  await drop(phone(gone));
  // A turn has 20 s on its clock.
  await tv.waitForTimeout(GONE_MS + 1_500);
  await shot(tv, 'memory-match');
  await expect(turn).not.toHaveText(gone, { timeout: 2_000 });
  await expect(tv.getByTestId('mm-score')).toHaveCount(3);
});

test('Reaction Duel: the round ends once everyone whose phone is here has tapped', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, phone } = await start(browser, 'Reaction Duel', ['Ann', 'Bob', 'Cleo']);
  const light = tv.getByTestId('rd-light');
  await expect(light).toHaveAttribute('data-state', 'wait', { timeout: 10_000 });
  await drop(phone('Cleo'));
  await expect(light).toHaveAttribute('data-state', 'go', { timeout: 10_000 });
  // Quicker than a person can react counts as a false start.
  await tv.waitForTimeout(300);
  await Promise.all(['Ann', 'Bob'].map((name) => gesture(phone(name).getByTestId('gesture'))));
  // Taps are waited for until 4.5 s after green; green is 2.5 s after the round starts at the soonest, so the phone has been gone for 3 s by then.
  await tv.waitForTimeout(1_500);
  await shot(tv, 'reaction-duel');
  await expect(light).toHaveAttribute('data-state', 'reveal', { timeout: 500 });
  await expect(tv.getByTestId('rd-runner')).toHaveCount(3);
});

test('Spy Among Us: the clues start without a player whose phone is gone having looked at their card', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, phone } = await start(browser, 'Spy Among Us', ['Ann', 'Bob', 'Cleo']);
  await expect(tv.getByText('Round 1/3')).toBeVisible({ timeout: 20_000 });
  await drop(phone('Cleo'));
  for (const name of ['Ann', 'Bob']) {
    const card = phone(name).getByRole('button', { name: 'Hold to peek' });
    const at = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true };
    await card.dispatchEvent('pointerdown', at);
    await expect(phone(name).getByTestId('controller-secret')).toBeVisible();
    await card.dispatchEvent('pointerup', at);
  }
  // Looking at the cards has 15 s on its clock.
  await tv.waitForTimeout(GONE_MS);
  await shot(tv, 'spy-among-us');
  await expect(tv.getByTestId('spy-call')).toContainText('say one clue', { timeout: 2_000 });
  await expect(tv.getByTestId('spy-seat')).toHaveCount(3);
});

test('Pass the Panic: the bomb is thrown past a player whose phone is gone, who keeps their seat', async ({ browser }) => {
  test.setTimeout(60_000);
  const names = ['Ann', 'Bob', 'Cy', 'Dee', 'Eli'];
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
  await expectSeats(tv, names);
  await chooseGame(phones[0]!, 'Pass the Panic');
  await gesture(phones[0]!.getByTestId('gesture'));

  const seats = tv.getByTestId('ptp-seat');
  await expect(tv.locator('.ptp')).toHaveAttribute('data-phase', 'play', { timeout: 15_000 });
  const holder = () => seats.evaluateAll((els) => els.findIndex((el) => ['hold', 'panic'].includes(el.getAttribute('data-pose')!)));
  const first = await holder();
  const gone = (first + 1) % 5;
  await phones[gone]!.context().close();

  // The first fuse is 12 s at its shortest; the row stops waiting for a phone after 3 s.
  await tv.waitForTimeout(3_600);
  await gesture(phones[first]!.getByTestId('gesture'), 'right');
  await expect(seats.nth((first + 2) % 5)).toHaveAttribute('data-pose', /hold|panic/, { timeout: 4_000 });
  await shot(tv, 'pass-the-panic');

  // Nobody passes again: it goes off in the hands of a player who is here.
  await expect(seats.and(tv.locator('[data-pose="boom"], [data-pose="out"]'))).toHaveCount(1, { timeout: 20_000 });
  await expect(seats.nth(gone)).toHaveAttribute('data-pose', 'idle');
  await expect(seats).toHaveCount(5);
});

test('License to Crash: a mate drives the car alone when the other phone of its crew is gone', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, phone } = await start(browser, 'License to Crash', ['Ann', 'Bob']);
  const [ann, bob] = [phone('Ann'), phone('Bob')];
  const wheel = 'Hold a side to steer';
  await expect(ann.getByLabel(wheel)).toBeVisible({ timeout: 10_000 });
  await expect(bob.getByLabel('Gas')).toBeVisible();
  await expect(bob.getByTestId('controller-big')).toHaveText('Lap 1/3', { timeout: 10_000 });

  // Ann has the wheel and Bob the pedals, and Ann's phone goes.
  await drop(ann);
  // The race has 120 s on its clock.
  await tv.waitForTimeout(GONE_MS);
  await shot(tv, 'license-to-crash');
  // The wheel is Bob's now, and the car goes without a foot on the gas.
  await expect(bob.getByLabel(wheel)).toBeVisible({ timeout: 2_000 });
  await expect(bob.getByLabel('Gas')).toHaveCount(0);
  await expect(bob.getByText('The car keeps its own speed')).toBeVisible();
  const car = tv.getByTestId('ltc-car');
  const x = () => car.evaluate((node) => parseFloat((node as HTMLElement).style.getPropertyValue('--x')));
  const from = await x();
  await expect.poll(x, { timeout: 3_000 }).not.toBe(from);
  // Ann still rides in it.
  await expect(car.locator('.ltc__rider .avatar')).toHaveCount(2);
});

test('Heist: the guards go to the next player when the lookout\'s phone is gone', async ({ browser }) => {
  test.setTimeout(60_000);
  const { tv, phone } = await start(browser, 'Heist', ['Ann', 'Bob', 'Cleo']);
  const [ann, bob, cleo] = [phone('Ann'), phone('Bob'), phone('Cleo')];
  await expect(tv.getByTestId('hst')).toHaveAttribute('data-phase', 'play', { timeout: 10_000 });
  await expect(tv.getByTestId('hst-lookout')).toContainText('Ann');
  await expect(ann.getByTestId('hst-pad-guard')).toHaveCount(2);
  await expect(bob.getByTestId('hst-pad-guard')).toHaveCount(0);

  await drop(ann);
  // The vault has 80 s on its clock.
  await tv.waitForTimeout(GONE_MS);
  await shot(tv, 'heist');
  await expect(tv.getByTestId('hst-lookout')).toContainText('Bob', { timeout: 2_000 });
  await expect(bob.getByTestId('hst-pad-guard')).toHaveCount(2);
  await expect(bob.getByTestId('gesture')).toHaveAccessibleName('Tap to jam the guards');
  // Bob's thief is put down, Ann has one at the stairs, and Cleo still sneaks.
  await expect(tv.getByTestId('hst-thief')).toHaveCount(2);
  await gesture(cleo.getByTestId('gesture'), 'right');
  await expect(tv.locator('[data-testid="hst-thief"][data-x="2"][data-y="1"]')).toHaveCount(1);
});
