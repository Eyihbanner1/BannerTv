import { focusedKey } from '../../navigation/spatial';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';

// Preserve the horizontal remote shortcuts where a row of choices wraps.
export function choiceArrows(direction: string) {
  if (direction !== 'left' && direction !== 'right') return true;
  const current = document.querySelector('[data-focus-key="' + focusedKey() + '"]');
  if (current?.parentElement?.hasAttribute('data-stack')) return false;
  const next = direction === 'left' ? current?.previousElementSibling : current?.nextElementSibling;
  const key = next?.getAttribute('data-focus-key');
  if (!key) return false;
  void setFocus(key);
  return false;
}
