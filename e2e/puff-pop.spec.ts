import { expect, test, type Browser, type Page } from '@playwright/test';
import { PHONE, buttonCount, chooseGame, expectApart, expectSeats, gesture, openPhone as joinPhone, openTv } from './harness';

type Mic = 'allowed' | 'refused';

/**
 * A phone whose microphone the test controls. An allowed one hears a low rumble, the sound of breath
 * on a microphone, as loud as `window.blow(0..1)` says; a refused one answers the question with no.
 */
async function openPhone(browser: Browser, joinUrl: string, name: string, mic: Mic): Promise<Page> {
  const context = await browser.newContext(PHONE);
  await context.addInitScript((answer) => {
    Object.assign(DeviceMotionEvent, { requestPermission: () => Promise.resolve('granted') });
    navigator.mediaDevices.getUserMedia = async () => {
      if (answer === 'refused') throw new DOMException('Permission denied', 'NotAllowedError');
      const audio = new AudioContext();
      const noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      const source = new AudioBufferSourceNode(audio, { buffer: noise, loop: true });
      const rumble = new BiquadFilterNode(audio, { type: 'lowpass', frequency: 700 });
      const breath = new GainNode(audio, { gain: 0.005 });
      const out = audio.createMediaStreamDestination();
      source.connect(rumble).connect(breath).connect(out);
      source.start();
      await audio.resume();
      Object.assign(window, { blow: (strength: number) => (breath.gain.value = 0.005 + strength) });
      return out.stream;
    };
  }, mic);
  const phone = await context.newPage();
  await phone.goto(joinUrl);
  await phone.getByLabel('Your name').fill(name);
  await phone.getByRole('button', { name: 'Join' }).tap();
  return phone;
}

const blow = (phone: Page, strength: number) => phone.evaluate((s) => (window as unknown as { blow(s: number): void }).blow(s), strength);
const popped = (tv: Page, seat: number) => tv.getByTestId('pf-seat').nth(seat).getAttribute('data-popped').then(Number);
const full = (tv: Page, seat: number) => tv.getByTestId('pf-seat').nth(seat).getAttribute('data-full').then(Number);

test('Puff Pop: blowing into the microphone pops balloons, and a phone that refuses it pumps by tapping', async ({ browser }) => {
  test.setTimeout(90_000);
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann', 'allowed');
  const bob = await openPhone(browser, joinUrl, 'Bob', 'allowed');
  const cy = await openPhone(browser, joinUrl, 'Cy', 'refused');
  await expectSeats(tv, ['Ann', 'Bob', 'Cy']);
  const looks = await tv.getByTestId('seat').locator('.avatar').evaluateAll((all) => all.map((el) => el.getAttribute('data-avatar')));

  await chooseGame(ann, 'Puff Pop');
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'puff-pop');
  await expect(tv.getByTestId('pf-seat')).toHaveCount(3);
  // Each player blows as the character they built, in seat order.
  for (const [seat, look] of looks.entries()) {
    await expect(tv.getByTestId('pf-seat').nth(seat).locator('.avatar')).toHaveAttribute('data-avatar', look!);
  }

  // The microphone is asked for with a tap, before the first balloon.
  for (const phone of [ann, bob, cy]) {
    await expect(phone.getByText('Tap to turn on your microphone')).toBeVisible();
    await gesture(phone.getByTestId('gesture'));
  }
  // A phone that hears shows how loud it is.
  for (const phone of [ann, bob]) await expect(phone.getByTestId('controller-level')).toBeVisible();
  await expect(cy.getByText('Tap to turn on your microphone')).toBeHidden();
  await expect(cy.getByTestId('controller-level')).toHaveCount(0);

  await expect(ann.getByText('Blow into your phone!')).toBeVisible({ timeout: 10_000 });
  // A screen reader names the button after the way each phone can play.
  await expect(ann.getByTestId('gesture')).toHaveAccessibleName('Blow into your phone!');
  await expect(cy.getByTestId('gesture')).toHaveAccessibleName('Tap fast to pump it up!');
  await expect(cy.getByText('Tap fast to pump it up!')).toBeVisible();
  // The host's End game is the only button on any phone.
  expect(await buttonCount(ann)).toBeLessThanOrEqual(1);
  for (const phone of [bob, cy]) expect(await buttonCount(phone)).toBe(0);

  // A quiet room blows nothing up.
  await tv.waitForTimeout(1_000);
  expect(await full(tv, 0)).toBe(0);

  // Ann blows hard and Bob gently: hers pop, and his only grows.
  await Promise.all([blow(ann, 1), blow(bob, 0.04)]);
  await expect.poll(() => popped(tv, 0), { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  await Promise.all([blow(ann, 0), blow(bob, 0)]);
  expect(await popped(tv, 1)).toBeLessThan(await popped(tv, 0));
  expect((await popped(tv, 1)) + (await full(tv, 1))).toBeGreaterThan(0);
  await expect(tv.getByTestId('pf-seat').nth(0)).toHaveAttribute('data-leads', 'true');
  // Her phone counts the same pops as the TV.
  await expect.poll(async () => Number(await ann.getByTestId('controller-big').innerText())).toBe(await popped(tv, 0));

  // Cy pumps with taps: five units of air each, the first balloon holds ninety.
  const pad = cy.getByTestId('gesture');
  for (let i = 0; i < 17; i++) await gesture(pad);
  await expect.poll(() => full(tv, 2)).toBeCloseTo(85 / 90, 2);
  expect(await popped(tv, 2)).toBe(0);
  await gesture(pad);
  await expect.poll(() => popped(tv, 2)).toBe(1);
  await expect(cy.getByTestId('controller-big')).toHaveText('1');
  // The burst is the sprite kit's pop effect, and the phone acts out its gesture.
  await expect(tv.getByTestId('pf-seat').nth(2).locator('[data-sprite="pop"]')).toBeVisible();
  await expect(cy.locator('[data-sprite="tap"]')).toBeVisible();
  // On its side, the phone keeps the count clear of the bar and still fits what it says.
  await cy.setViewportSize({ width: 740, height: 340 });
  await expectApart(cy.getByTestId('controller-big'), cy.getByTestId('controller-fill'));
  await expect(cy.getByText('Tap fast to pump it up!')).toBeInViewport({ ratio: 1 });
  await expect(ann.locator('[data-sprite="blow"]')).toBeVisible();

  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 40_000 });
  await expect(tv.getByTestId('results')).toContainText('Ann');
});

test('Puff Pop: a full row keeps whole names, an even shake, calm balloons on request, and no burst or string nobody earned', async ({ browser }) => {
  test.setTimeout(90_000);
  const names = ['Maximiliano', 'Guillermina', 'Christopher', 'Ana Sofia', 'Bartholomew', 'Bob', 'Zed the Great', 'Q'].map((name) => name.slice(0, 12));
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) phones.push(await joinPhone(browser, joinUrl, name));
  await expectSeats(tv, names);
  await chooseGame(phones[0]!, 'Puff Pop');
  await gesture(phones[0]!.getByTestId('gesture'));
  await expect(tv.getByTestId('pf-seat')).toHaveCount(8);

  // Every name is on its plate whole, not cut to a letter or two.
  const cut = await tv.locator('.pf__name').evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
  expect.soft(cut).toEqual([]);

  // Taps fill the first balloon to where it strains; it shakes as far left as right.
  await expect(tv.locator('.pf')).toHaveAttribute('data-state', 'blowing', { timeout: 10_000 });
  const pad = phones[0]!.getByTestId('gesture');
  await expect(async () => {
    await gesture(pad);
    await expect(tv.getByTestId('pf-seat').nth(0).locator('.pf__balloon--straining')).toBeVisible({ timeout: 300 });
  }).toPass();
  const balloon = tv.getByTestId('pf-seat').nth(0).locator('.pf__balloon');
  await expect(balloon).toHaveClass(/pf__balloon--straining/);
  const shake = await balloon.evaluate(async (el) => {
    const seen = new Set<number>();
    for (const until = performance.now() + 600; performance.now() < until; ) {
      seen.add(Math.sign(Math.round(new DOMMatrix(getComputedStyle(el).transform).e * 10)));
      await new Promise(requestAnimationFrame);
    }
    return [...seen].sort();
  });
  expect.soft(shake).toEqual([-1, 1]);
  // A TV that asks for less motion gets still balloons.
  await tv.emulateMedia({ reducedMotion: 'reduce' });
  await expect.soft(balloon).toHaveCSS('animation-name', 'none');
  await tv.emulateMedia({ reducedMotion: 'no-preference' });

  // A TV reloaded after a pop draws the count, not the burst again.
  await expect(async () => {
    await gesture(pad);
    await expect.poll(() => popped(tv, 0), { timeout: 300 }).toBe(1);
  }).toPass();
  await tv.reload();
  await expect.poll(() => popped(tv, 0)).toBe(1);
  expect.soft(await tv.locator('[data-sprite="pop"]').count()).toBe(0);

  // At the bell the balloons go, and no string is left hanging beside the players.
  await expect(tv.locator('.pf')).toHaveAttribute('data-state', 'over', { timeout: 40_000 });
  const strings = await tv.locator('.pf__air').evaluateAll((all) => all.filter((el) => getComputedStyle(el, '::after').display !== 'none').length);
  expect(strings).toBe(0);
});
