/**
 * A diagnostics failure must never start a retry, suppress a result or change
 * how a provider failure reaches the caller. Keep the original error intact.
 */
export function beginObservation<T>(start: () => ((result: T) => void) | undefined) {
  try {
    const report = start();
    if (!report) return;
    return (result: T) => {
      try {
        report(result);
      } catch {
        /* No report for this attempt. */
      }
    };
  } catch {
    return;
  }
}
