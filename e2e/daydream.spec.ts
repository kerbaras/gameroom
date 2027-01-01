import { expect, type Page } from '@playwright/test';
import { PHONE, buttonCount, chooseGame, gesture, openTv, test } from './harness';

const CAST = [
  { name: 'Ann', avatar: { animal: 0, color: 0, outfit: 1, accessory: 1 } },
  { name: 'Bob', avatar: { animal: 7, color: 2, outfit: 3, accessory: 2 } },
  { name: 'Cleo', avatar: { animal: 3, color: 3, outfit: 4, accessory: 5 } },
  { name: 'Dan', avatar: { animal: 1, color: 1, outfit: 2, accessory: 4 } },
  { name: 'Eve', avatar: { animal: 4, color: 5, outfit: 5, accessory: 3 } },
];
const look = (name: string) => Object.values(CAST.find((p) => p.name === name)!.avatar).join('.');

/** How long a phone or the TV may take to show what the server sent: seconds, over a slow link. */
const SLOW_LINK_MS = 15_000;

const status = (phone: Page) => phone.locator('.controller__note');

/** Swipes up the card on show once the phone asks for one and its deck is open, then waits for the phone to hear back. */
async function play(phone: Page, asking: RegExp) {
  await expect(status(phone)).toHaveText(asking, { timeout: SLOW_LINK_MS });
  await gesture(phone.getByTestId('gesture'), 'up', '[data-state="open"]');
  await expect(status(phone)).not.toHaveText(asking, { timeout: SLOW_LINK_MS });
}

test('each player sits at the table as the avatar they built, through to the results', async ({ browser }) => {
  test.setTimeout(300_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const { name, avatar } of CAST) {
    const context = await browser.newContext(PHONE);
    await context.addInitScript((built) => localStorage.setItem('gameroom.avatar', JSON.stringify(built)), avatar);
    const phone = await context.newPage();
    await phone.goto(joinUrl);
    await phone.getByLabel('Your name').fill(name);
    await phone.getByRole('button', { name: 'Join' }).tap();
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, 'Daydream');
  await gesture(phones[0]!.getByTestId('gesture'));

  const sub = tv.getByTestId('dd-sub');
  const cast = tv.getByTestId('dd-player');
  // Five players tell one story each.
  for (const [round, { name: teller }] of CAST.entries()) {
    await expect(sub).toContainText('Choose a card', { timeout: 20_000 });
    await expect(cast).toHaveCount(CAST.length);
    for (const [i, { name }] of CAST.entries()) {
      await expect(cast.nth(i).locator('.avatar')).toHaveAttribute('data-avatar', look(name));
      await expect(cast.nth(i)).toHaveAttribute('data-action', name === teller ? 'look' : 'idle');
    }
    await expect(tv.locator('.dd__title .avatar')).toHaveAttribute('data-avatar', look(teller));
    // The stage is the kit's: its scenery behind a shore of its tiles, with its fixtures and wisps on it.
    await expect(tv.locator('.dd')).toHaveCSS('background-image', /backdrop/);
    await expect(tv.locator('.dd__ground i')).toHaveCount(40);
    await expect(tv.locator('.dd__fixture')).toHaveCount(12);
    await expect(tv.locator('.dd__wisp')).toHaveCount(2);

    const tellerPhone = phones[round]!;
    const others = phones.filter((phone) => phone !== tellerPhone);
    // The first storyteller says the clue out loud and types nothing; the rest type theirs.
    if (round > 0) await tellerPhone.getByLabel('Type a clue or say it').fill(`Clue ${round + 1}`);
    // Only whoever has a card to flick up is shown the cue for it.
    await expect(tellerPhone.locator('[data-sprite="swipeUp"]')).toBeVisible();
    await expect(others[0]!.locator('[data-sprite="swipeUp"]')).toHaveCount(0);
    if (round === 0) {
      const picture = tellerPhone.getByTestId('controller-picture');
      // Each subject keeps the size it was drawn at, and a screen reader hears what is on the card.
      const resized = await picture.locator('[data-subject]').evaluateAll((all) => all.filter((one) => getComputedStyle(one).height !== 'auto').length);
      expect(resized).toBe(0);
      await expect(tellerPhone.getByTestId('gesture')).toHaveAccessibleDescription(/^Dream card with an? .+ and an? .+$/);
      // On its side, under the browser's bars and on half a screen, the cards show and the field can be tapped.
      const upright = tellerPhone.viewportSize()!;
      for (const [width, height] of [[568, 320], [568, 250], [360, 400]] as const) {
        await tellerPhone.setViewportSize({ width, height });
        expect((await picture.boundingBox())!.height).toBeGreaterThan(70);
        await expect(tellerPhone.getByTestId('controller-option')).toBeInViewport({ ratio: 1 });
        await tellerPhone.getByTestId('controller-field').tap();
        await expect(tellerPhone.getByTestId('controller-field')).toBeFocused();
        await tellerPhone.getByTestId('controller-field').blur();
      }
      await tellerPhone.setViewportSize(upright);
    }
    await play(tellerPhone, /Give a clue/);
    // The headline is the storyteller and words, and the cards are kit sprites: nothing is left to a system emoji font.
    const title = tv.getByTestId('dd-title');
    await expect(title).toHaveText(round > 0 ? `“Clue ${round + 1}”` : `Listen to ${teller}`, { timeout: SLOW_LINK_MS });
    await expect(title.locator('.avatar')).toHaveCount(round > 0 ? 0 : 1);
    if (round === 0) await expect(title.locator('.avatar')).toHaveAttribute('data-avatar', look(teller));
    const hand = others[0]!.getByTestId('controller-picture').locator('.dd-art');
    await expect(hand.locator('[data-subject="hero"]')).toHaveCount(1);
    await expect(others[0]!.locator('.dd-art text')).toHaveCount(0);
    for (const phone of others) await play(phone, /Bluff/);
    await expect(sub).toContainText('Vote on your phone', { timeout: SLOW_LINK_MS });
    for (const phone of others) await play(phone, /Which card/);

    await expect(sub).toContainText('card was number', { timeout: SLOW_LINK_MS });
    await expect(tv.locator('.dd-slot--story [data-sprite="star"]')).toBeVisible();
    await expect(tv.locator('[data-testid="dd-player"]:is([data-action="cheer"], [data-action="lose"])')).toHaveCount(CAST.length);
    const owners = tv.getByTestId('dd-owner');
    await expect(owners).toHaveCount(CAST.length);
    for (const owner of await owners.all()) {
      await expect(owner.locator('.avatar')).toHaveAttribute('data-avatar', look((await owner.innerText()).trim()));
    }
    const voters = tv.getByTestId('dd-voter').locator('.avatar');
    await expect(voters).toHaveCount(others.length);
    const voted = await voters.evaluateAll((sprites) => sprites.map((sprite) => sprite.getAttribute('data-avatar')).sort());
    expect(voted).toEqual(CAST.filter((p) => p.name !== teller).map((p) => look(p.name)).sort());
    for (const phone of phones) expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
  }
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 20_000 });
});
