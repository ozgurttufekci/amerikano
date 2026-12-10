import {
  addBots,
  createTable,
  expect,
  joinTable,
  perform,
  robot,
  snap,
  startGame,
  test,
} from './helpers';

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
