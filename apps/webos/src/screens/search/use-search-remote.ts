import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useRef } from 'react';
import { useScreenSlot } from '../../app/screen-slot';
import { focusedKey } from '../../navigation/spatial';
import { useBack } from '../../navigation/use-back';

const field = 'search-field';
const keypad = 'search-key-';
const keys = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890'
  .split('')
  .concat(['space', 'erase', 'clearText', 'submit']);
export const searchKeys = keys;

const directions = ['left', 'up', 'right', 'down'];
const keyOf = (el: HTMLElement) => el.dataset.focusKey!;
const children = (line: HTMLElement) =>
  Array.from(line.querySelectorAll<HTMLElement>('[data-focus-key]'));

// The title rails translate as they load. Navigate in drawn row order, never by the
// distance to a transformed tile or a placeholder left by a disappearing source.
export function useSearchRemote(term: string) {
  const root = useRef<HTMLDivElement>(null);
  const slot = useScreenSlot();
  const lastKeyRef = useRef('');
  const lastResultRef = useRef('');
  const lastColumn = useRef(0);
  const returnToKeyboard = () => {
    if (!lastKeyRef.current) return false;
    lastResultRef.current = focusedKey();
    void setFocus(lastKeyRef.current);
    return true;
  };
  useBack('screen', () => {
    if (
      !slot.get() ||
      !root.current?.querySelector('[data-search-right] [data-focused=true]') ||
      document.querySelector('[role=dialog]')
    )
      return false;
    return returnToKeyboard();
  });
  useEffect(() => {
    lastResultRef.current = '';
  }, [term]);
  useEffect(() => {
    let lastRepeat = 0;
    const previous = new WeakMap<HTMLElement, string>();
    function move(event: KeyboardEvent) {
      const dir = directions[event.keyCode - 37];
      const screen = root.current;
      if (
        !dir ||
        !screen ||
        !slot.get() ||
        event.defaultPrevented ||
        document.querySelector('[role=dialog]')
      )
        return;
      const key = focusedKey();
      if (!key.startsWith('search-')) return;
      if (
        key === field &&
        (dir === 'left' || dir === 'right') &&
        document.activeElement?.tagName === 'INPUT'
      )
        return;
      const horizontal = dir === 'left' || dir === 'right';
      const step = dir === 'left' || dir === 'up' ? -1 : 1;
      function go(target?: string) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat && Date.now() - lastRepeat < 100) return;
        lastRepeat = Date.now();
        if (target && target !== key) void setFocus(target);
      }
      const right = screen.querySelector<HTMLElement>('[data-search-right]');
      const allLines = () =>
        right
          ? Array.from(
              right.querySelectorAll<HTMLElement>('[data-search-line],[data-row-key]'),
            ).filter((x) => x.querySelector('[data-focus-key]'))
          : [];
      const first = (line?: HTMLElement) => {
        if (!line) return;
        if (line.dataset.rowKey) return line.dataset.rowKey;
        const before = previous.get(line);
        if (before && children(line).some((item) => keyOf(item) === before)) return before;
        return line.querySelector<HTMLElement>('[data-focus-key]')?.dataset.focusKey;
      };
      const enterResults = (remember: boolean) => {
        const lines = allLines();
        if (
          remember &&
          lastResultRef.current &&
          lines.some((line) => children(line).some((el) => keyOf(el) === lastResultRef.current))
        )
          return lastResultRef.current;
        const posters = remember && lines.find((line) => line.dataset.rowKey);
        if (posters) return first(posters);
        const body = lines.find(
          (line) => !line.dataset.searchLine || line.dataset.searchLine === 'body',
        );
        return first(body ?? lines[0]);
      };
      if (key === field) {
        if (dir === 'left') return;
        if (dir === 'right') return go(first(allLines()[0]));
        if (dir === 'up' || !screen.querySelector('[data-focus-key=search-key-A]')) return go();
        // Native text entry has always allowed Down to go straight to results.
        if (term && (!lastKeyRef.current || document.activeElement?.tagName === 'INPUT'))
          return go(enterResults(false) ?? keypad + 'A');
        return go(lastKeyRef.current || keypad + 'A');
      }
      if (key.startsWith(keypad)) {
        lastKeyRef.current = key;
        const i = keys.indexOf(key.slice(keypad.length));
        if (i < 0) return;
        const column = i < 36 ? i % 6 : i === 36 ? Math.min(2, lastColumn.current) : i - 34;
        if (i < 36) lastColumn.current = column;
        else if (i === 37 && dir === 'left') lastColumn.current = 2;
        if (horizontal) {
          if (dir === 'left' && (i === 36 || (i < 36 && column === 0))) return;
          if (dir === 'right' && column === 5) return go(enterResults(true));
          return go(keypad + keys[i + step]);
        }
        if (i < 6 && step < 0) return go(field);
        if (i >= 36 && step > 0)
          return go(
            screen.querySelector<HTMLElement>('[data-focus-key^="search-recent-"]')?.dataset
              .focusKey,
          );
        if (i >= 36) return go(keypad + keys[30 + column]);
        if (i >= 30 && step > 0) return go(keypad + keys[36 + Math.max(0, column - 2)]);
        return go(keypad + keys[i + step * 6]);
      }
      if (key.startsWith('search-recent-')) {
        if (dir === 'up') {
          const firstRecent = screen.querySelector<HTMLElement>(
            '[data-focus-key="search-recent-0"]',
          );
          const current = screen.querySelector<HTMLElement>('[data-focused=true]');
          if (firstRecent && current && current.offsetTop > firstRecent.offsetTop + 15) return;
          return go(lastKeyRef.current || keypad + 'space');
        }
        return;
      }
      const lines = allLines();
      const row = lines.findIndex((line) => line.querySelector('[data-focused=true]'));
      if (row < 0) return;
      const line = lines[row]!;
      const items = children(line);
      const index = items.findIndex((el) => keyOf(el) === key);
      if (index < 0) return;
      if (!line.dataset.rowKey) previous.set(line, key);
      if (horizontal) {
        if (items[index + step]) {
          if (line.dataset.rowKey) return; // Let the virtual rail move by index.
          return go(keyOf(items[index + step]!));
        }
        if (dir === 'right') return go();
        lastResultRef.current = key;
        // With a voice query there is no previous keypad key. The left edge of
        // any shelf still needs a route to edit with the on-screen remote.
        if (!lastKeyRef.current && (line.dataset.rowKey || line.dataset.searchLine === 'body'))
          lastKeyRef.current = keypad + 'F';
        return go(lastKeyRef.current || field);
      }
      return go(first(lines[row + step]));
    }
    window.addEventListener('keydown', move, true);
    return () => window.removeEventListener('keydown', move, true);
  }, [slot, term]);
  return { root, lastKeyRef, lastResultRef };
}
