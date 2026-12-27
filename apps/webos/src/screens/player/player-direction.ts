/** Focus follows the visible rows. Share the same route with Magic Remote wheel events,
 * which bypass the focused component's arrow handler. */
export function verticalTarget(key: string, down: boolean, skip: boolean): string | null {
  if (key === 'player-back' || key === 'player-more-toggle') return down ? 'player-play' : null;
  if (key === 'player-skip-chrome') return down ? 'player-seek' : 'player-play';
  if (key === 'player-seek')
    return down ? 'player-tracks-button' : skip ? 'player-skip-chrome' : 'player-play';
  if (key.endsWith('-button')) return down ? null : 'player-seek';
  if (!down)
    return key === 'player-back10' || key === 'player-restart'
      ? 'player-back'
      : 'player-more-toggle';
  return skip ? 'player-skip-chrome' : 'player-seek';
}
