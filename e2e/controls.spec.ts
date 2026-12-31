import { expect, type Browser, type Page } from '@playwright/test';
import { WORDS } from '@tapup/games/word-bomb/words';
import { chooseGame, gesture, openPhone, openTv, test, textsOf } from './harness';

/** A TV and a phone for each name, with the first phone's game started. */
async function room(browser: Browser, game: string, names: string[]) {
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) {
    const phone = await openPhone(browser, joinUrl, name);
    await expect(phone.locator('.me')).toBeVisible();
    phones.push(phone);
  }
  await chooseGame(phones[0]!, game);
  await gesture(phones[0]!.getByTestId('gesture'));
  return { tv, phones };
}

const note = (phone: Page) => phone.locator('.controller__note');
const field = (phone: Page) => phone.getByTestId('controller-field');
const deck = (phone: Page) => phone.getByTestId('gesture');

/** The Word Bomb phones as [holds the bomb, waits]. */
async function bombHolder(phones: Page[]): Promise<[Page, Page]> {
  await expect(note(phones[0]!)).toHaveText(/Your turn|has the bomb/, { timeout: 15_000 });
  const first = /Your turn/.test(await note(phones[0]!).innerText());
  return first ? [phones[0]!, phones[1]!] : [phones[1]!, phones[0]!];
}

test('the TV shows a word while it is typed without a pause', async ({ browser }) => {
  const { tv, phones } = await room(browser, 'Word Bomb', ['Ann', 'Bob']);
  const [holder] = await bombHolder(phones);
  const typed = 'zzzzzzzzzzzz';
  const shown = await textsOf(tv.getByTestId('wb-typing'));
  // Faster than the phone shares: a key every 150 ms, for 1.8 s.
  await field(holder).pressSequentially(typed, { delay: 150 });
  const early = (await shown()).filter((text) => /^z+$/.test(text) && text.length < typed.length);
  expect(early.length).toBeGreaterThanOrEqual(3);
  await expect(tv.getByTestId('wb-typing')).toHaveText(typed);
});

test('letters typed before the turn are still there when it starts', async ({ browser }) => {
  const { tv, phones } = await room(browser, 'Word Bomb', ['Ann', 'Bob']);
  const [holder, next] = await bombHolder(phones);
  await field(next).fill('station');
  const prompt = (await tv.getByTestId('wb-prompt').innerText()).toLowerCase();
  await field(holder).fill([...WORDS].find((word) => word.includes(prompt))!);
  await field(holder).press('Enter');
  await expect(note(next)).toHaveText(/Your turn/);
  await expect(field(next)).toHaveValue('station');
  await expect(tv.getByTestId('wb-typing')).toHaveText('station');
  // What was typed for a turn goes with it.
  await field(next).fill('zzz');
  await expect(note(next)).not.toHaveText(/Your turn/, { timeout: 20_000 });
  await expect(field(next)).toHaveValue('');
});

test('a second flick after the last card is played casts no vote', async ({ browser }) => {
  const { tv, phones } = await room(browser, 'Daydream', ['Ann', 'Bob', 'Cleo', 'Dan']);
  const sub = tv.getByTestId('dd-sub');
  await expect(sub).toContainText('Choose a card', { timeout: 20_000 });
  const [teller, ...others] = phones;
  await gesture(deck(teller!), 'up');
  const last = others.pop()!;
  for (const phone of [...others, last]) await expect(note(phone)).toHaveText(/Bluff/, { timeout: 15_000 });
  for (const phone of others) {
    await gesture(deck(phone), 'up');
    await expect(note(phone)).not.toHaveText(/Bluff/);
  }
  // The flick again of a player whose first seemed not to land: by then the cards to vote on are under the thumb.
  await gesture(deck(last), 'up');
  await last.waitForTimeout(200);
  await gesture(deck(last), 'up');
  await expect(sub).toContainText('Vote on your phone');
  await expect(sub).toContainText('Dan');
  await last.waitForTimeout(1_000);
  await expect(note(last)).toHaveText(/Which card/);
  await expect(deck(last)).toHaveAttribute('data-state', 'open');
  // The vote is theirs to cast once they have seen the cards.
  await gesture(deck(last), 'up');
  await expect(deck(last)).toHaveAttribute('data-state', 'locked');
  await expect(sub).not.toContainText('Dan');
});

test('when the time to pick runs out the word on the phone is taken', async ({ browser }) => {
  const { tv, phones } = await room(browser, 'Sketch and Guess', ['Ann', 'Bob']);
  await expect(tv.getByTestId('sg-status')).toContainText('is picking a word', { timeout: 15_000 });
  const said = await tv.getByTestId('sg-status').innerText();
  const drawer = phones[said.includes('Ann') ? 0 : 1]!;
  const option = drawer.getByTestId('controller-option');
  const first = await option.innerText();
  await gesture(deck(drawer), 'left');
  await gesture(deck(drawer), 'left');
  const third = await option.innerText();
  expect(third).not.toBe(first);
  await expect(drawer.getByTestId('controller-big')).toHaveText(third, { timeout: 15_000 });
});
