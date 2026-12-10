/**
 * Helpers for the end-to-end tests, including a robot that plays a seat
 * through the real interface. It decides with the same code as the computer
 * players and then clicks, so a game played by the robot exercises every
 * control on the table.
 */

import { test as base, expect, type Page } from '@playwright/test';
import {
  botWantsSteal,
  chooseBotAction,
  layOffOptions,
  readings,
  swapIndex,
  type Action,
  type CardId,
} from '../src/engine';
import type { Snapshot } from '../src/protocol';

/** Like Playwright's `test`, but a test fails if its page throws an uncaught error. */
export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await use(errors);
      expect(errors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** The snapshot the page is showing, or null before a table has loaded. */
export function snap(page: Page): Promise<Snapshot | null> {
  return page.evaluate(() => window.__amk?.table().snapshot ?? null);
}

export async function createTable(page: Page, name: string): Promise<string> {
  await page.goto('/');
  await page.getByTestId('name').fill(name);
  await page.getByTestId('create').click();
  await expect(page.getByTestId('lobby')).toBeVisible();
  return (await page.getByTestId('table-code').innerText()).trim();
}

export async function joinTable(page: Page, code: string, name: string): Promise<void> {
  await page.goto(`/t/${code}`);
  await page.getByTestId('name').fill(name);
  await page.getByTestId('take-seat').click();
  await expect(page.getByTestId('lobby')).toBeVisible();
}

export async function addBots(page: Page, count: number): Promise<void> {
  const seats = page.getByTestId('lobby-seat');
  const before = await seats.count();
  for (let i = 1; i <= count; i++) {
    await page.getByTestId('add-bot').click();
    await expect(seats).toHaveCount(before + i);
  }
}

export async function startGame(page: Page, startingRound = 1): Promise<void> {
  if (startingRound !== 1) {
    await page.getByTestId('start-round').selectOption(String(startingRound));
    await expect(page.getByTestId('start-round')).toHaveValue(String(startingRound));
  }
  await page.getByTestId('start').click();
  await expect(page.getByTestId('table')).toBeVisible();
}

/** Waits until the cards in the hand have stopped moving. */
export async function atRest(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-hand] .slot')].every(
      (slot) => slot.getAnimations().length === 0,
    ),
  );
}

/** Waits until the page shows a newer snapshot and no command is on its way. */
export async function changed(page: Page, version: number, timeout = 60_000): Promise<void> {
  await page.waitForFunction(
    (v) => {
      const table = window.__amk?.table();
      return !!table && !table.busy && (table.snapshot?.version ?? 0) > v;
    },
    version,
    { timeout },
  );
}

/** Selects exactly these cards in the hand. */
export async function select(page: Page, cards: readonly CardId[]): Promise<void> {
  const clear = page.getByTestId('act-clear');
  if (await clear.count()) await clear.click();
  for (const id of cards) {
    // The top-left corner of a card is never covered by its neighbours.
    await page
      .locator(`[data-testid="hand"] [data-card="${id}"]`)
      .click({ position: { x: 7, y: 12 } });
  }
}

/** After a move that may need a choice: answers the dialog if it comes up. */
async function settle(page: Page, version: number, option: number): Promise<void> {
  await page.waitForFunction(
    (v) => {
      const table = window.__amk?.table();
      const moved = !!table && !table.busy && (table.snapshot?.version ?? 0) > v;
      return moved || document.querySelector('[data-testid="choice"]') !== null;
    },
    version,
    { timeout: 30_000 },
  );
  if (await page.getByTestId('choice').count()) {
    await page.getByTestId(`choice-${Math.max(0, option)}`).click();
    await changed(page, version);
  }
}

/** Performs one game action through the interface and waits for it to take effect. */
export async function perform(page: Page, snapshot: Snapshot, action: Action): Promise<void> {
  const version = snapshot.version;
  const game = snapshot.game!;
  switch (action.type) {
    case 'draw':
      await page.getByTestId('stock').click();
      break;
    case 'take':
      await page.getByTestId('discard').click();
      break;
    case 'discard':
      await select(page, [action.card]);
      await page.getByTestId('act-discard').click();
      break;
    case 'finish':
      await select(page, [action.discard]);
      await page.getByTestId('act-finish').click();
      break;
    case 'open':
      await select(
        page,
        action.melds.flatMap((meld) => meld.cards),
      );
      await page.getByTestId('act-open').click();
      await settle(page, version, 0);
      return;
    case 'meld': {
      await select(page, action.meld.cards);
      await page.getByTestId('act-meld').click();
      const wanted = action.meld;
      const index = readings(wanted.cards).findIndex(
        (option) =>
          option.kind === wanted.kind &&
          (option.kind !== 'run' || wanted.kind !== 'run' || option.lo === wanted.lo),
      );
      await settle(page, version, index);
      return;
    }
    case 'layoff': {
      await select(page, action.cards);
      await page.locator(`[data-meld="${action.meldId}"]`).click();
      const meld = game.melds.find((item) => item.id === action.meldId)!;
      const options = layOffOptions(meld, action.cards);
      const both = action.cards.length === 1 && swapIndex(meld, action.cards[0]) >= 0;
      const index = both ? 0 : options.findIndex((o) => o.kind === 'run' && o.lo === action.lo);
      await settle(page, version, index);
      return;
    }
    case 'swap': {
      await select(page, [action.card]);
      await page.locator(`[data-meld="${action.meldId}"]`).click();
      await settle(page, version, 1);
      return;
    }
    default:
      throw new Error(`robot cannot perform ${action.type}`);
  }
  await changed(page, version);
}

/**
 * Plays the page's seat until `stop` says so: draws, opens, melds, lays
 * off, swaps, steals, discards and presses Ready, all through the interface.
 */
export async function robot(
  page: Page,
  stop: (snapshot: Snapshot) => boolean,
  maxSteps = 4000,
): Promise<Snapshot> {
  for (let step = 0; step < maxSteps; step++) {
    const snapshot = await snap(page);
    if (!snapshot) {
      await page.waitForFunction(() => !!window.__amk?.table().snapshot);
      continue;
    }
    if (stop(snapshot)) return snapshot;
    const game = snapshot.game;
    const you = snapshot.you;
    if (!game || game.status === 'over') {
      await changed(page, snapshot.version);
      continue;
    }
    if (game.status === 'roundEnd') {
      if (!game.ready[you]) await page.getByTestId('ready').click();
      await changed(page, snapshot.version);
      continue;
    }
    const offer = game.steal;
    if (offer && offer.eligible.includes(you) && offer.mine === null) {
      // The offer can lapse at any moment, taking the buttons with it.
      const answered = await page
        .getByTestId(botWantsSteal(game) ? 'steal-yes' : 'steal-no')
        .click({ timeout: 1_500 })
        .then(() => true)
        .catch(() => false);
      if (answered) {
        await page.waitForFunction((card) => {
          const now = window.__amk?.table().snapshot?.game?.steal;
          return !now || now.card !== card || now.mine !== null;
        }, offer.card);
      }
      continue;
    }
    if (game.turn !== you) {
      await changed(page, snapshot.version);
      continue;
    }
    const action = chooseBotAction(game);
    // The discard has to wait until the others have had their chance at the last one.
    if ((action.type === 'discard' || action.type === 'finish') && game.steal) {
      await changed(page, snapshot.version);
      continue;
    }
    await perform(page, snapshot, action);
  }
  throw new Error('The robot did not finish');
}
