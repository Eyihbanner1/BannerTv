import { describe, expect, it } from 'vitest';
import { verticalTarget } from './player-direction';

describe('vertical remote and wheel navigation', () => {
  for (const skip of [false, true]) {
    it('walks down and back up through every row ' + (skip ? 'with Skip' : 'without Skip'), () => {
      const path = [
        'player-more-toggle',
        'player-play',
        ...(skip ? ['player-skip-chrome'] : []),
        'player-seek',
        'player-tracks-button',
      ];
      path.forEach((key, index) => {
        expect(verticalTarget(key, true, skip)).toBe(path[index + 1] ?? null);
        expect(verticalTarget(key, false, skip)).toBe(path[index - 1] ?? null);
      });
    });
    it('gets back to the timeline from each tool', () => {
      for (const key of ['tracks', 'quality', 'streams', 'info', 'episodes']) {
        expect(verticalTarget('player-' + key + '-button', false, skip)).toBe('player-seek');
        expect(verticalTarget('player-' + key + '-button', true, skip)).toBe(null);
      }
    });
  }
});
