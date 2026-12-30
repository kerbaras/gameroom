import { expect, type Page } from '@playwright/test';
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
