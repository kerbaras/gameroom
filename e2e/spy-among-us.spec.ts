import { expect, test, type Locator, type Page } from '@playwright/test';
import { buttonCount, chooseGame, gesture, openPhone, openTv } from './harness';

const NAMES = ['Ann', 'Bob', 'Cleo'];

/** Presses the secret card, reads it, and lets go: the card only shows while a finger is on it. */
async function peek(phone: Page): Promise<string> {
  const card = phone.getByTestId('spy-card');
  const box = (await card.boundingBox())!;
  const at = { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
  await card.dispatchEvent('pointerdown', at);
  const secret = await phone.getByTestId('spy-secret').innerText();
  await card.dispatchEvent('pointerup', at);
  await expect(phone.getByTestId('spy-secret')).toHaveCount(0);
  return secret;
}

/** Swipes the pick card until it shows `label`. */
async function swipeTo(card: Locator, label: string) {
  for (let i = 0; i < 8 && !(await card.innerText()).includes(label); i++) await gesture(card, 'left');
  await expect(card).toContainText(label);
}

test('three phones find the spy by voice and vote, through three rounds to the results', async ({ browser }) => {
  test.setTimeout(180_000);
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of NAMES) {
    const phone = await openPhone(browser, joinUrl, name);
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, 'Spy Among Us');
  await gesture(phones[0]!.getByTestId('gesture'));

  for (let round = 1; round <= 3; round++) {
    await expect(tv.getByText(`Round ${round}/3`)).toBeVisible({ timeout: 20_000 });
    await expect(tv.getByTestId('spy-seat')).toHaveCount(3);

    // One phone is the spy; the others hold the same word, which the TV never shows.
    const secrets: string[] = [];
    for (const phone of phones) secrets.push(await peek(phone));
    const spy = secrets.indexOf('SPY');
    const crew = [0, 1, 2].filter((i) => i !== spy);
    const word = secrets[crew[0]!]!;
    expect(secrets.filter((s) => s === 'SPY')).toHaveLength(1);
    expect(secrets[crew[1]!]).toBe(word);
    await expect(tv.locator('body')).not.toContainText(word);

    // Each player in turn is called on the TV and ends their turn from the phone: by button, or by swiping up.
    for (let turn = 0; turn < 3; turn++) {
      await expect(tv.getByTestId('spy-call')).toContainText('say one clue');
      const called = (await tv.getByTestId('spy-call').innerText()).split(',')[0]!;
      const phone = phones[NAMES.indexOf(called)]!;
      await expect(phone.getByTestId('spy-pad-status')).toContainText('Your turn');
      expect(await buttonCount(phone)).toBeLessThanOrEqual(2);
      if (turn === 0) await gesture(phone.getByTestId('spy-card'), 'up');
      else await phone.getByRole('button', { name: 'I said my clue' }).tap();
      await expect(tv.getByTestId('spy-call')).not.toContainText(`${called},`);
    }

    await expect(tv.getByTestId('spy-call')).toHaveText('Who is the spy?');
    await expect(tv.locator('body')).not.toContainText(word);
    const accuse = async (voter: number, suspect: number) => {
      const card = phones[voter]!.getByTestId('spy-pick');
      await swipeTo(card, NAMES[suspect]!);
      expect(await buttonCount(phones[voter]!)).toBeLessThanOrEqual(2);
      if (voter === crew[0]) await gesture(card, 'up');
      else await phones[voter]!.getByRole('button', { name: `Accuse ${NAMES[suspect]}` }).tap();
    };

    if (round === 2) {
      // The room gets it wrong: the spy walks.
      await accuse(crew[0]!, crew[1]!);
      await accuse(crew[1]!, crew[0]!);
      await accuse(spy, crew[0]!);
      await expect(tv.getByTestId('spy-call')).toHaveText(`${NAMES[spy]} got away!`);
      await expect(phones[spy]!.getByTestId('spy-pad-result')).toContainText('+4');
    } else {
      await accuse(crew[0]!, spy);
      await accuse(crew[1]!, spy);
      await accuse(spy, crew[0]!);
      await expect(tv.getByTestId('spy-call')).toHaveText(`${NAMES[spy]} is the spy!`);
      await expect(tv.locator('.spy__seat[data-spy]')).toContainText(NAMES[spy]!);
      // The caught spy gets one guess; in round 1 it is the right one.
      await expect(phones[spy]!.getByText('What was the word?')).toBeVisible();
      const card = phones[spy]!.getByTestId('spy-pick');
      if (round === 1) await swipeTo(card, word);
      await phones[spy]!.getByRole('button', { name: /^Guess / }).tap();
      await expect(tv.getByTestId('spy-call')).toHaveText(`${NAMES[spy]} was the spy!`);
      await expect(phones[crew[0]!]!.getByTestId('spy-pad-result')).toContainText('+2');
      if (round === 1) await expect(phones[spy]!.getByTestId('spy-pad-result')).toContainText('+2');
    }
    await expect(tv.getByTestId('spy-word')).toContainText(word);
  }
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 20_000 });
});

test('the TV shows every call in full when the names are as long as they come', async ({ browser }) => {
  test.setTimeout(90_000);
  // Twelve of the widest letters: the longest name the join form takes.
  const names = ['WWWWWWWWWWWW', 'MMMMMMMMMMMM', 'WMWMWMWMWMWM'];
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) {
    const phone = await openPhone(browser, joinUrl, name);
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, 'Spy Among Us');
  await gesture(phones[0]!.getByTestId('gesture'));

  const call = tv.getByTestId('spy-call');
  /** The call reads `text` with none of it cut off, inside its board, and the board stays clear of the line-up. */
  const expectWholeCall = async (text: string | RegExp) => {
    await expect(call).toHaveText(text);
    const cut = await call.evaluate((el) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
    expect(cut, `"${await call.innerText()}" is cut`).toBe(false);
    const board = (await tv.locator('.spy__board').boundingBox())!;
    const title = (await call.boundingBox())!;
    expect(title.x).toBeGreaterThanOrEqual(board.x);
    expect(title.x + title.width).toBeLessThanOrEqual(board.x + board.width);
    for (const seat of await tv.getByTestId('spy-seat').all()) {
      expect((await seat.boundingBox())!.y).toBeGreaterThanOrEqual(board.y + board.height);
    }
  };

  const secrets: string[] = [];
  for (const phone of phones) secrets.push(await peek(phone));
  const spy = secrets.indexOf('SPY');

  for (let turn = 0; turn < 3; turn++) {
    await expect(call).toContainText('say one clue');
    const called = (await call.innerText()).split(',')[0]!;
    await expectWholeCall(`${called}, say one clue!`);
    await phones[names.indexOf(called)]!.getByRole('button', { name: 'I said my clue' }).tap();
    await expect(call).not.toContainText(`${called},`);
  }

  await expect(call).toHaveText('Who is the spy?');
  for (const [voter, phone] of phones.entries()) {
    const suspect = names[voter === spy ? (spy + 1) % 3 : spy]!;
    await swipeTo(phone.getByTestId('spy-pick'), suspect);
    await phone.getByRole('button', { name: `Accuse ${suspect}` }).tap();
  }
  await expectWholeCall(`${names[spy]} is the spy!`);
  await phones[spy]!.getByRole('button', { name: /^Guess / }).tap();
  await expectWholeCall(`${names[spy]} was the spy!`);
});
