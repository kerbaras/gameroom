import { expect, test } from '@playwright/test';
import { chooseGame, gesture, hold, openPhone, openTv } from './harness';

test('when the host drops, the next player runs the room until the host is back', async ({ browser }) => {
  const { tv, joinUrl } = await openTv(browser);
  const ann = await openPhone(browser, joinUrl, 'Ann');
  const bob = await openPhone(browser, joinUrl, 'Bob');
  await chooseGame(ann, 'Count Up');
  await gesture(ann.getByTestId('gesture'));
  await expect(bob.getByRole('button', { name: 'Tap anywhere, fast' })).toBeEnabled({ timeout: 10_000 });
  const endGame = bob.getByRole('button', { name: 'End game' });
  await expect(endGame).toBeHidden();

  // Mid game: Bob can end it a few seconds after Ann's phone goes.
  await ann.close();
  await expect(endGame).toBeVisible({ timeout: 10_000 });

  // Ann is back: the room is hers again.
  const back = await ann.context().newPage();
  await back.goto(joinUrl);
  await expect(back.getByRole('button', { name: 'End game' })).toBeVisible();
  await expect(endGame).toBeHidden();

  // Results: with Ann gone again, Bob picks what is next.
  await back.close();
  await expect(tv.getByTestId('results')).toBeVisible({ timeout: 25_000 });
  await expect(tv.getByText('Bob, pick what is next on your phone.')).toBeVisible({ timeout: 10_000 });
  await hold(bob.getByRole('button', { name: 'Home' }));
  await expect(bob.getByText('You are the host.')).toBeVisible();
});
