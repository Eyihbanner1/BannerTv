import type { Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Read the destination's position BEFORE the move. A virtual list can move the
// viewport to follow focus, leaving the next item under the same screen pixel.
function snapshot() {
  const boxes: Record<string, number[]> = {};
  let current = '';
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-focus-key]'))) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
    const key = el.dataset.focusKey!;
    const r = el.getBoundingClientRect();
    boxes[key] = [r.left + r.width / 2, r.top + r.height / 2];
    if (el.dataset.focused === 'true') current = key;
  }
  return { boxes, current };
}

export async function checkDirections(page: Page, name: string, directory: string) {
  const moves = [];
  const original = await page.evaluate(snapshot);
  const depth = /^(still|skip|next|live)$/.test(name)
    ? 1
    : /^(settings|lock|search|addons|install|rows|home|menu|health|plays|report|dependencies|player|services|mine|new|sources|style|timing)$/.test(
          name,
        )
      ? 12
      : 6;
  for (const key of ['Down', 'Up', 'Right', 'Left'] as const) {
    for (let step = 0; step < depth; step++) {
      const a = await page.evaluate(snapshot);
      await page.keyboard.press('Arrow' + key);
      await page.waitForTimeout(165);
      const b = await page.evaluate(snapshot);
      const axis = key === 'Left' || key === 'Right' ? 0 : 1;
      const sign = key === 'Up' || key === 'Left' ? -1 : 1;
      const from = a.current,
        to = b.current;
      const delta =
        a.boxes[from] && a.boxes[to]
          ? Math.round(sign * (a.boxes[to]![axis]! - a.boxes[from]![axis]!))
          : null;
      const status =
        !from || !to
          ? 'missing'
          : from === to
            ? 'held'
            : delta === null
              ? 'transition'
              : delta < -8
                ? 'opposite'
                : delta <= 8
                  ? 'cross-axis'
                  : 'forward';
      const target = b.boxes[to];
      const outside =
        !!target && (target[0]! < 0 || target[0]! > 1920 || target[1]! < 0 || target[1]! > 1080);
      moves.push({ key, from, to, delta, status, outside });
      if (
        status === 'held' ||
        status === 'missing' ||
        (to.startsWith('rail-') && !from.startsWith('rail-'))
      )
        break;
    }
  }
  writeFileSync(resolve(directory, 'keys-' + name + '.json'), JSON.stringify(moves));
  const lastMove = moves[moves.length - 1];
  if (lastMove && lastMove.to.startsWith('rail-') && !original.current.startsWith('rail-')) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(230);
  }
  const last = await page.evaluate(snapshot);
  if (original.current && last.current !== original.current && last.boxes[original.current]) {
    const [x, y] = last.boxes[original.current]!;
    if (x! > 0 && y! > 0 && x! < 1920 && y! < 1080) await page.mouse.move(x!, y!, { steps: 3 });
  }
}
