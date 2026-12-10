import { addBots, atRest, createTable, expect, robot, startGame, test } from './helpers';

test('a round can be played on a phone', async ({ page }) => {
  test.setTimeout(240_000);
  await createTable(page, 'Phone');
  await addBots(page, 3);
  await startGame(page);

  // Nothing spills over the edge of the screen, and the hand wraps instead of shrinking.
  const fits = (): Promise<boolean> =>
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await fits()).toBe(true);
  const hand = page.getByTestId('hand');
  await expect(hand.locator('[data-card]')).toHaveCount(13);
  await expect(hand.locator('.hand-row')).toHaveCount(2);

  // Every card shows enough of itself to be tapped.
  await atRest(page);
  const strips = await hand.locator('[data-card]').evaluateAll((cards) =>
    cards.map((card, index) => {
      const box = card.getBoundingClientRect();
      const next = cards[index + 1]?.getBoundingClientRect();
      const sameRow = next && Math.abs(next.top - box.top) < 2;
      return sameRow ? next.left - box.left : box.width;
    }),
  );
  expect(Math.min(...strips)).toBeGreaterThanOrEqual(24);

  const end = await robot(page, (s) => (s.game?.roundNo ?? 0) >= 2);
  expect(end.game!.scores[0]).toHaveLength(4);
  expect(await fits()).toBe(true);
});
