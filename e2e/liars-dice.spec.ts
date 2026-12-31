import { expect, type Browser, type Page } from '@playwright/test';
import { chooseGame, expectSeats, gesture, openPhone, openTv, test } from './harness';

test("Liar's Dice: the bid is made on the dial, and only the player whose turn it is has controls", async ({
  browser,
}) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  const built = await Promise.all([ann, bob].map((phone) => phone.locator('.me .avatar').getAttribute('data-avatar')));

  await chooseGame(ann, "Liar's Dice");
  await gesture(ann.getByTestId('gesture'));
  await expect(tv.getByTestId('stage')).toHaveAttribute('data-game', 'liars-dice');

  // Every row is the character its player built, and the player to act stands on the bid board too.
  for (const [seat, avatar] of built.entries()) {
    await expect(tv.getByTestId('ld-row').nth(seat).locator('.avatar')).toHaveAttribute('data-avatar', avatar!);
  }
  await expect(tv.getByTestId('ld-turn').locator('.avatar')).toHaveCount(1);
  // The table is set from the sprite kit.
  await expect(tv.locator('[data-sprite="chest"]')).toBeVisible();

  const dial = (phone: Page) => phone.getByRole('button', { name: /Tap to bid/ });
  const liar = (phone: Page) => phone.getByRole('button', { name: 'Liar!' });
  const board = tv.getByTestId('ld-turn');
  let last = '';
  /** The phone whose turn it is now, and the other. The TV can hear of a new turn later than the phones do. */
  const onTurn = async (): Promise<[Page, Page]> => {
    const name = async () => ((await board.innerText()).startsWith('Ann') ? 'Ann' : 'Bob');
    await expect.poll(name).not.toBe(last);
    last = await name();
    return last === 'Ann' ? [ann, bob] : [bob, ann];
  };

  // The opener has nothing to challenge. From the second turn on a bid stands, so Liar! is offered:
  // the third turn is the opener's again, and by then the host and the guest have each faced one.
  for (let turn = 0; turn < 3; turn++) {
    const [phone, other] = await onTurn();
    await expect(dial(phone)).toBeVisible();
    await expect(liar(phone)).toHaveCount(turn === 0 ? 0 : 1);
    await expect(phone.getByTestId('controller-hand').locator('.die')).toHaveCount(5);
    // The phone that waits has its dice and nothing to press.
    await expect(other.getByTestId('gesture')).toHaveCount(0);
    await expect(other.getByTestId('controller-hand').locator('.die')).toHaveCount(5);
    await gesture(dial(phone));
    await expect(dial(phone)).toHaveCount(0);
  }

  // A swipe turns the dial and does not bid.
  const [bidder] = await onTurn();
  const shown = bidder.getByTestId('controller-big');
  await expect(shown).toHaveText('1 ×');
  await gesture(dial(bidder), 'up');
  await expect(shown).toHaveText('2 ×');
  // A swipe that falls short does neither, and the next one works as usual.
  await gesture(dial(bidder), 'up', undefined, 20);
  await gesture(dial(bidder), 'up');
  await expect(shown).toHaveText('3 ×');
  // Assistive technology activates the dial with a click that no pointer made.
  await dial(bidder).evaluate((el) => (el as HTMLElement).click());
  await expect(dial(bidder)).toHaveCount(0);

  const [caller] = await onTurn();
  await liar(caller).tap();
  await expect(caller.getByText(/The bid was 3/)).toBeVisible();
  await expect(tv.locator('[data-sprite="bell"]')).toBeVisible();
});

test("Liar's Dice: the dial turns on the phone before the server has answered", async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await expectSeats(tv, ['Ann', 'Bob']);
  await chooseGame(ann, "Liar's Dice");
  await gesture(ann.getByTestId('gesture'));
  const board = tv.getByTestId('ld-turn');
  const opener = (await board.innerText()).startsWith('Ann') ? ann : bob;

  // From its reload on, what the server tells the opener's phone can be held back.
  let hold = false;
  const held: (() => void)[] = [];
  await opener.routeWebSocket(/./, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => (hold ? held.push(() => socket.send(message)) : socket.send(message)));
  });
  await opener.reload();
  const dial = opener.getByRole('button', { name: /Tap to bid/ });
  const shown = opener.getByTestId('controller-big');
  await expect(shown).toHaveText('1 ×');
  hold = true;
  await gesture(dial, 'up');
  await expect(shown).toHaveText('2 ×');
  await gesture(dial, 'up');
  await expect(shown).toHaveText('3 ×');

  // The answers change nothing, and the bid is the one the phone showed.
  hold = false;
  held.forEach((tell) => tell());
  await expect(shown).toHaveText('3 ×');
  await gesture(dial);
  await expect(tv.getByTestId('ld-bid')).toContainText('3');
});

/** A room playing Liar's Dice on a 720p TV, and the phone whose turn it is. */
async function table(browser: Browser, names: string[]) {
  const { tv, joinUrl } = await openTv(browser);
  const phones: Page[] = [];
  for (const name of names) phones.push(await openPhone(browser, joinUrl, name));
  await expectSeats(tv, names);
  await chooseGame(phones[0]!, "Liar's Dice");
  await gesture(phones[0]!.getByTestId('gesture'));
  const board = tv.getByTestId('ld-turn');
  await expect(board).toBeVisible();
  const onTurn = async () => names.indexOf(await board.locator('b').innerText());
  /** The player to act bids what the dial shows, and the turn passes. */
  const bid = async () => {
    const seat = await onTurn();
    await gesture(phones[seat]!.getByRole('button', { name: /Tap to bid/ }));
    await expect.poll(onTurn).not.toBe(seat);
  };
  return { tv, phones, onTurn, bid };
}

test("Liar's Dice: a row shows the whole of an ordinary name beside five dice", async ({ browser }) => {
  const names = ['Valentina', 'Sebastian'];
  const { tv, phones, onTurn, bid } = await table(browser, names);
  const cut = () =>
    tv.locator('.ld__name').evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
  expect(await cut()).toEqual([]);
  // And beside five dice face up with their count, at the reveal.
  await bid();
  await phones[await onTurn()]!.getByRole('button', { name: 'Liar!' }).tap();
  await expect(tv.locator('.ld__tally')).toHaveCount(2);
  expect(await cut()).toEqual([]);
});

test("Liar's Dice: eight rows and the rule under them fit the screen, the last row's turn included", async ({ browser }) => {
  const { tv, onTurn, bid } = await table(browser, ['Ann', 'Bob', 'Cy', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal']);
  while ((await onTurn()) !== 7) await bid();
  await expect(tv.getByTestId('ld-row').last()).toHaveClass(/ld__row--turn/);
  // The row has slid into place.
  await tv.waitForTimeout(300);
  for (const size of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }, { width: 2560, height: 1080 }]) {
    await tv.setViewportSize(size);
    const { top, bottom, sign, floor } = await tv.evaluate(() => {
      const boxes = [...document.querySelectorAll('.ld__row, .ld__rule')].map((el) => el.getBoundingClientRect());
      return {
        top: Math.min(...boxes.map((box) => box.top)),
        bottom: Math.max(...boxes.map((box) => box.bottom)),
        sign: document.querySelector('.ld__sign')!.getBoundingClientRect().bottom,
        floor: document.querySelector('.ld__stage')!.getBoundingClientRect().bottom,
      };
    });
    // Between the sign and the foot of the bid board, as the column is with fewer players.
    expect(top, `${size.width}x${size.height}`).toBeGreaterThanOrEqual(sign);
    expect(bottom, `${size.width}x${size.height}`).toBeLessThanOrEqual(floor);
  }
});

test("Liar's Dice: when a long name wraps the turn line, the colon stays with the name", async ({ browser }) => {
  const { tv, bid } = await table(browser, ['Bartholomew1', 'Maximilianus']);
  await bid();
  const { colon, name } = await tv.getByTestId('ld-turn').evaluate((line) => {
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent!.indexOf(':');
      if (at < 0) continue;
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      break;
    }
    const box = line.querySelector('b')!.getBoundingClientRect();
    return { colon: range.getBoundingClientRect().top, name: { top: box.top, bottom: box.bottom } };
  });
  expect(colon).toBeGreaterThanOrEqual(name.top);
  expect(colon).toBeLessThan(name.bottom);
});
