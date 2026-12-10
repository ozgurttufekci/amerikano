import {
  addBots,
  atRest,
  createTable,
  expect,
  joinTable,
  perform,
  robot,
  snap,
  startGame,
  test,
} from './helpers';
import { seededUrl, steadyUrl } from '../playwright.config';
import { finishDiscards } from '../src/client/game/moves';

test('two people and a computer player play a round together', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();

  const code = await createTable(host, 'Host');
  await joinTable(guest, code, 'Guest');
  await expect(host.getByTestId('lobby-seat')).toHaveCount(2);
  await addBots(host, 1);
  await expect(guest.getByTestId('lobby-seat')).toHaveCount(3);

  // Only the host can change the settings or start; the guest sees the changes.
  await expect(guest.getByTestId('start')).toHaveCount(0);
  await expect(guest.getByTestId('turn-timer')).toBeDisabled();
  await host.getByTestId('turn-timer').selectOption('120');
  await expect(guest.getByTestId('turn-timer')).toHaveValue('120');

  await startGame(host);
  await expect(guest.getByTestId('table')).toBeVisible();
  await expect(host.getByTestId('hand').locator('[data-card]')).toHaveCount(13);
  await expect(guest.getByTestId('hand').locator('[data-card]')).toHaveCount(13);

  const secondRound = (s: { game: { roundNo: number } | null }): boolean =>
    (s.game?.roundNo ?? 0) >= 2;
  const [a, b] = await Promise.all([robot(host, secondRound), robot(guest, secondRound)]);

  // Both saw the same result for round one.
  expect(a.game!.scores[0]).toEqual(b.game!.scores[0]);
  expect(a.game!.scores[0]).toHaveLength(3);
  await expect(host.getByTestId('table')).toHaveAttribute('data-round', '2');
  await expect(guest.getByTestId('table')).toHaveAttribute('data-round', '2');

  // The score sheet shows it.
  await host.getByTestId('open-scores').click();
  const firstRow = host.getByTestId('scores').locator('tbody tr').first();
  await expect(firstRow.locator('td')).toHaveText(a.game!.scores[0]!.map(String));

  await hostContext.close();
  await guestContext.close();
});

test('a game against the computer runs to the end, and a rematch returns to the lobby', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await createTable(page, 'Solo');
  await addBots(page, 2);
  await startGame(page, 12);
  await expect(page.getByTestId('contract')).toContainText('Run of 5');

  const end = await robot(page, (s) => s.phase === 'finished');
  expect(end.game!.status).toBe('over');
  expect(end.game!.scores[11]).not.toBeNull();
  expect(end.game!.scores[12]).not.toBeNull();
  expect(end.game!.scores[0]).toBeNull();

  await expect(page.getByTestId('game-over')).toBeVisible();
  await expect(page.getByTestId('winner')).not.toBeEmpty();
  await page.getByTestId('rematch').click();
  await expect(page.getByTestId('lobby')).toBeVisible();
  await expect(page.getByTestId('lobby-seat')).toHaveCount(3);
});

test('reloading the page keeps the seat, the cards and the turn', async ({ page }) => {
  await createTable(page, 'Reload');
  await addBots(page, 1);
  await startGame(page);

  const before = (await snap(page))!;
  expect(before.game!.turn).toBe(before.you);
  await perform(page, before, { type: 'draw' });
  const drawn = (await snap(page))!;
  expect(drawn.game!.hand).toHaveLength(14);

  await page.reload();
  await expect(page.getByTestId('table')).toBeVisible();
  await expect(page.getByTestId('hand').locator('[data-card]')).toHaveCount(14);
  const after = (await snap(page))!;
  expect([...after.game!.hand].sort()).toEqual([...drawn.game!.hand].sort());
  expect(after.game!.phase).toBe('play');

  // And the game goes on.
  await perform(page, after, { type: 'discard', card: after.game!.hand[0] });
  await expect(page.getByTestId('hand').locator('[data-card]')).toHaveCount(13);
});

test('a visitor cannot join a game that has started, and a missing table says so', async ({
  browser,
  page,
}) => {
  const code = await createTable(page, 'Host');
  await addBots(page, 1);
  await startGame(page);

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`/t/${code}`);
  await expect(visitor.getByText('Game in progress')).toBeVisible();
  await visitor.goto('/t/ZZZZ');
  await expect(visitor.getByText('No such table')).toBeVisible();
  await visitor.context().close();
});

test('leaving a game hands the seat to the computer', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createTable(host, 'Host');
  await joinTable(guest, code, 'Guest');
  await startGame(host);
  await expect(guest.getByTestId('table')).toBeVisible();

  await guest.getByTestId('open-menu').click();
  await guest.getByTestId('leave').click();
  await guest.getByTestId('leave-confirm').click();
  await expect(guest).toHaveURL(/\/$/);

  // The host carries on against the computer, which now plays the guest's seat.
  await expect(host.getByTestId('seat-1')).toContainText('Left');
  const done = await robot(host, (s) => (s.game?.turns ?? 0) >= 6 || s.game?.status !== 'playing');
  expect(done.game!.players[1].auto).toBe(true);

  await hostContext.close();
  await guestContext.close();
});

test('the game is available in Turkish, with its rules', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('create')).toHaveText('Create a table');
  await page.getByRole('button', { name: 'Türkçe' }).click();
  await expect(page.getByTestId('create')).toHaveText('Masa kur');
  await expect(page.locator('html')).toHaveAttribute('lang', 'tr');

  await page.getByRole('button', { name: 'Nasıl oynanır?' }).click();
  await expect(page.getByRole('heading', { name: 'Amerikano nasıl oynanır?' })).toBeVisible();
  await expect(page.getByText("5'li seri + 5'li seri")).toBeVisible();

  // The choice is remembered.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Amerikano nasıl oynanır?' })).toBeVisible();
});

test('the connection check reports a live stream', async ({ page }) => {
  await page.goto('/diag');
  await expect(page.getByTestId('diag-server')).toContainText('Memory');
  await expect(page.getByTestId('diag-echo')).toHaveAttribute('data-ok', 'true');
  await page.getByTestId('diag-run').click();
  await expect(page.getByTestId('diag-stream')).toHaveAttribute('data-state', 'ok', {
    timeout: 20_000,
  });
});

test('the app can be installed and starts without a connection', async ({ page, request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons as { src: string }[]) {
    const response = await request.get(icon.src);
    expect(response.ok(), icon.src).toBe(true);
    expect(response.headers()['content-type']).toBe('image/png');
  }

  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
      );
    }
  });

  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Amerikano' })).toBeVisible();
  await expect(page.getByText('You are offline')).toBeVisible();
});

test('the host lets the computer play for an absent player, who then takes over again', async ({
  browser,
}) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createTable(host, 'Host');
  await joinTable(guest, code, 'Guest');
  await startGame(host);
  await expect(guest.getByTestId('table')).toBeVisible();

  // While the guest is at the table the host cannot take their seat away.
  await host.getByTestId('open-menu').click();
  await expect(host.getByTestId('handover-1')).toBeDisabled();
  await host.keyboard.press('Escape');

  // The guest wanders off.
  await guest.goto('about:blank');
  await expect(host.getByTestId('seat-1')).toContainText('Away');
  await host.getByTestId('open-menu').click();
  await host.getByTestId('handover-1').click();
  await expect(host.getByTestId('menu')).toContainText('On autopilot');
  await host.keyboard.press('Escape');

  // The computer plays the guest's turns.
  const later = await robot(host, (s) => (s.game?.turns ?? 0) >= 4);
  expect(later.game!.players[1].auto).toBe(true);

  // The guest comes back, finds the computer in their seat and takes over.
  await guest.goto(`/t/${code}`);
  await guest.getByTestId('take-over').click();
  await expect(guest.getByTestId('take-over')).toHaveCount(0);
  expect((await snap(guest))!.game!.players[1].auto).toBe(false);
  await expect(host.getByTestId('seat-1')).not.toContainText('On autopilot');

  await hostContext.close();
  await guestContext.close();
});

test('the table recovers when the connection drops and comes back', async ({ page, context }) => {
  await createTable(page, 'Tunnel');
  await addBots(page, 1);
  await startGame(page);
  await expect(page.getByTestId('hand').locator('[data-card]')).toHaveCount(13);

  await context.setOffline(true);
  await expect(page.getByText('Connection lost')).toBeVisible({ timeout: 20_000 });
  await context.setOffline(false);
  await expect(page.getByText('Connection lost')).toHaveCount(0, { timeout: 20_000 });

  // Nothing was lost, and play continues.
  const now = (await snap(page))!;
  await perform(page, now, { type: 'draw' });
  await expect(page.getByTestId('hand').locator('[data-card]')).toHaveCount(14);
});

test('cards can be sorted, rearranged by dragging, and selected', async ({ page }) => {
  await createTable(page, 'Sorter');
  await addBots(page, 1);
  await startGame(page);
  const cards = page.getByTestId('hand').locator('[data-card]');
  const order = (): Promise<string[]> =>
    cards.evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.card!));
  const suitsOf = (ids: string[]): string =>
    ids.map((id) => (id[0] === 'X' ? 'X' : id[1])).join('');

  // By suit: each suit forms one block.
  await expect(page.getByTestId('sort')).toHaveAttribute('data-sort', 'suit');
  const bySuit = await order();
  expect(suitsOf(bySuit)).toMatch(/^H*S*D*C*X*$/);

  // By rank.
  await page.getByTestId('sort').click();
  await expect(page.getByTestId('sort')).toHaveAttribute('data-sort', 'rank');
  const byRank = await order();
  const ranks = byRank.map((id) => (id[0] === 'X' ? 99 : 'A23456789TJQK'.indexOf(id[0])));
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  expect([...byRank].sort()).toEqual([...bySuit].sort());

  // Drag the first card to the far end, once the cards have stopped moving.
  await atRest(page);
  const first = byRank[0];
  const from = (await cards.first().boundingBox())!;
  const to = (await cards.last().boundingBox())!;
  await page.mouse.move(from.x + 8, from.y + 14);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 16, { steps: 4 });
  await page.mouse.move(to.x + to.width - 6, to.y + 20, { steps: 12 });
  await page.mouse.up();
  // For a moment after a drag, clicks are ignored so that the drop itself is not taken for one.
  await page.waitForTimeout(150);
  await expect(page.getByTestId('sort')).toHaveAttribute('data-sort', 'custom');
  const dragged = await order();
  expect(dragged[dragged.length - 1]).toBe(first);
  expect(dragged.slice(0, -1)).toEqual(byRank.slice(1));
  // Dragging is not selecting.
  await expect(page.getByTestId('hand').locator('.slot.sel')).toHaveCount(0);

  // The arrangement survives drawing a card (the new one goes to the end) and a reload.
  await page.getByTestId('stock').click();
  await expect(cards).toHaveCount(14);
  const afterDraw = await order();
  expect(afterDraw.slice(0, 13)).toEqual(dragged);
  await page.reload();
  await expect(cards).toHaveCount(14);
  expect(await order()).toEqual(afterDraw);

  // Tapping selects, tapping again deselects; a wrong move is explained, not ignored.
  await cards.nth(2).click({ position: { x: 7, y: 12 } });
  await cards.nth(5).click({ position: { x: 7, y: 12 } });
  await expect(page.getByTestId('hand').locator('.slot.sel')).toHaveCount(2);
  // The button is marked unavailable, but pressing it still says why.
  await expect(page.getByTestId('act-discard')).toHaveAttribute('aria-disabled', 'true');
  await page.getByTestId('act-discard').click({ force: true });
  await expect(page.getByText('Select one card to discard.')).toBeVisible();
  await cards.nth(5).click({ position: { x: 7, y: 12 } });
  await expect(page.getByTestId('hand').locator('.slot.sel')).toHaveCount(1);
  await page.getByTestId('act-clear').click();
  await expect(page.getByTestId('hand').locator('.slot.sel')).toHaveCount(0);
});

test('reactions are seen by everyone at the table', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createTable(host, 'Host');
  await joinTable(guest, code, 'Guest');
  await startGame(host);
  await expect(guest.getByTestId('table')).toBeVisible();

  await guest.getByTestId('react').click();
  await guest.getByRole('button', { name: '🎉' }).click();
  await expect(host.getByTestId('seat-1').locator('.reaction')).toHaveText('🎉');
  await expect(guest.locator('.me .reaction')).toHaveText('🎉');
  // They fade away on their own.
  await expect(host.locator('.reaction')).toHaveCount(0, { timeout: 6_000 });

  await hostContext.close();
  await guestContext.close();
});

test('the start page offers the way back to a table, but not to one that is gone', async ({
  page,
}) => {
  const code = await createTable(page, 'Back');
  // A seat at a table that no longer exists, left over in this browser.
  await page.evaluate(() => {
    const seats = JSON.parse(localStorage.getItem('amk.sessions') ?? '{}');
    seats.ZZZZ = { token: 'x'.repeat(22), name: 'Back', at: Date.now() };
    localStorage.setItem('amk.sessions', JSON.stringify(seats));
  });

  await page.goto('/');
  const back = page.getByRole('button', { name: `Back to table ${code}` });
  await expect(back).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to table ZZZZ' })).toHaveCount(0);
  expect(
    await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('amk.sessions')!))),
  ).toEqual([code]);

  await back.click();
  await expect(page.getByTestId('lobby')).toBeVisible();
  await expect(page.getByTestId('lobby-seat')).toHaveCount(1);
});

test('a table that seems stuck gets a fresh connection', async ({ page }) => {
  test.skip(!steadyUrl, 'needs the server that keeps its streams open');
  await page.goto(`${steadyUrl}/`);
  await page.getByTestId('name').fill('Clock');
  await page.getByTestId('create').click();
  await addBots(page, 1);
  await startGame(page);
  const before = (await snap(page))!;
  expect(before.game!.turn).toBe(before.you);
  expect(before.game!.turnDeadline).not.toBeNull();

  let streams = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/events')) streams++;
  });

  // The device's clock jumps ahead. To the page the turn's time now seems
  // long over, and yet nothing has happened: the table looks stuck.
  await page.clock.setFixedTime(Date.now() + 200_000);

  // It opens a new connection, which also measures the clocks again.
  await expect.poll(() => streams, { timeout: 8_000 }).toBe(1);
  await expect
    .poll(() => page.evaluate(() => window.__amk!.table().offset), { timeout: 8_000 })
    .toBeLessThan(-150_000);
  // Once is enough: the table no longer looks stuck.
  await page.waitForTimeout(3_000);
  expect(streams).toBe(1);

  // Nothing was lost, and play goes on.
  const now = (await snap(page))!;
  expect(now.game!.hand).toEqual(before.game!.hand);
  await perform(page, now, { type: 'draw' });
  await expect(page.getByTestId('hand').locator('[data-card]')).toHaveCount(14);
});

test('the last round shows when the hand can be finished, and finishes it', async ({ page }) => {
  test.skip(!seededUrl, 'needs the server with a fixed deal');
  await page.goto(`${seededUrl}/`);
  await page.getByTestId('name').fill('Finisher');
  await page.getByTestId('create').click();
  await addBots(page, 1);
  await startGame(page, 13);
  await expect(page.getByTestId('contract')).toHaveText('Finish from hand');
  await expect(page.getByTestId('contract').locator('.done')).toHaveCount(0);

  // Play until the whole hand fits into sets and runs with one card to spare.
  const ready = await robot(page, (s) => {
    const game = s.game!;
    const mine = game.turn === s.you && game.phase === 'play';
    return game.status !== 'playing' || (mine && finishDiscards(game.hand).length > 0);
  });
  expect(ready.game!.status).toBe('playing');
  const options = finishDiscards(ready.game!.hand);

  // The table says so before any card is selected.
  await expect(page.getByTestId('status')).toContainText('You can finish');
  await expect(page.getByTestId('contract').locator('.done')).toHaveCount(1);
  const finish = page.getByTestId('act-finish');
  await expect(finish).toHaveAttribute('aria-disabled', 'false');

  // The first tap picks the card to discard; the second lays the hand down.
  await finish.click();
  const picked = page.getByTestId('hand').locator('.slot.sel');
  await expect(picked).toHaveCount(1);
  expect(options).toContain(await picked.getAttribute('data-card'));
  await finish.click();

  await expect(page.getByTestId('game-over')).toBeVisible();
  await expect(page.getByTestId('winner')).toHaveText('You win!');
  const end = (await snap(page))!;
  expect(end.game!.last).toMatchObject({ winner: end.you });
  expect(end.game!.totals[end.you]).toBe(0);
  // Nothing was laid down before the finish, so every meld on the table is the winner's.
  expect(end.game!.melds.every((meld) => meld.owner === end.you)).toBe(true);
});
