import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Button } from '../components/Button';
import { TRIALS, trialNames, trials } from '../data/trials';
import { dependencies } from '../data/dependencies';
import {
  DAYS,
  type HealthSnapshot,
  type Outcome,
  SERVICES,
  type WindowDays,
} from '../data/health-report';
import { storage } from '../data/storage';
import styles from './DependencyHealth.module.css';

const labels: Record<Outcome, string> = {
  ok: 'Answered',
  empty: 'Empty',
  denied: 'Access denied',
  limited: 'Rate limit',
  failed: 'Failed',
  timeout: 'Timed out',
};

function latency(ms: number | undefined) {
  if (ms === undefined) return '—';
  if (!Number.isFinite(ms)) return '>60 s';
  return ms < 1000 ? '≤' + ms + ' ms' : '≤' + ms / 1000 + ' s';
}

const descriptions = {
  history: 'Keep watched and unwatched changes for this profile on this TV.',
  identity: 'Check episode numbers against the original video IDs.',
  catalog: 'Find the same title in previously loaded catalogue rows.',
  metadata: 'Check top cast names and artwork availability against TMDB.',
  subtitles: 'Compare a single full track with the selected subtitles.',
  intro: 'Compare both ends of a learned intro within two seconds.',
};

export function LocalTrials() {
  const state = useSyncExternalStore(trials.subscribe, trials.get);
  return (
    <section className={styles.report} aria-label="Local comparisons">
      <div className={styles.top}>
        <h2>Local comparisons</h2>
        <span role="status">
          {state.flagsError
            ? state.ready
              ? 'Changes unsaved · Refresh to retry'
              : 'Comparison settings unavailable · Check storage'
            : 'Only on this profile · Providers stay in control'}
        </span>
      </div>
      <p>
        {state.flagsError && state.ready
          ? 'Previous settings may return on restart. Check storage and select Refresh before leaving.'
          : 'Turn on a comparison, then use BannerTV as usual. Results cover this session.'}
      </p>
      <div className={styles.list}>
        {trialNames.map((name) => {
          const enabled = state.enabled.includes(name);
          const counts = state.counts[name];
          const summary =
            name === 'history'
              ? state.historyError
                ? 'Could not save history · Refresh to retry'
                : state.events + ' changes recorded'
              : counts
                ? counts.match +
                  ' matched · ' +
                  counts.different +
                  ' differed · ' +
                  counts.unavailable +
                  ' unavailable'
                : 'No samples';
          return (
            <div key={name} className={styles.trial} data-testid={'trial-row-' + name}>
              <Button
                focusKey={'trial-' + name}
                label={TRIALS[name] + ' · ' + (enabled ? 'On' : 'Off')}
                onPress={() => trials.toggle(name)}
              />
              <div>
                {descriptions[name]}
                <p>{!state.ready ? 'Waiting for profile' : enabled ? summary : 'Off'}</p>
              </div>
            </div>
          );
        })}
      </div>
      <p>
        History keeps up to 5,000 changes on this TV. Turning it off pauses recording and keeps that
        copy.
      </p>
    </section>
  );
}

// Keep the original horizontal remote shortcuts alongside vertical navigation.
const periods = ['health-live', 'health-14', 'health-30', 'health-export'];
function windowArrow(index: number) {
  return (direction: string) => {
    if (direction !== 'left' && direction !== 'right') return true;
    const next = periods[index + (direction === 'right' ? 1 : -1)];
    if (!next) return true;
    void setFocus(next);
    return false;
  };
}

function age(at: number) {
  const min = Math.max(0, Math.floor((Date.now() - at) / 60000));
  if (!min) return 'just now';
  if (min < 60) return min + 'm ago';
  if (min < 1440) return Math.floor(min / 60) + 'h ago';
  return Math.floor(min / 1440) + 'd ago';
}

export function DependencyHealth({ revision }: { revision: number }) {
  const [report, setReport] = useState<HealthSnapshot>();
  const [period, setPeriod] = useState<WindowDays>();
  const [message, setMessage] = useState('');
  const select = (days?: WindowDays) => {
    setPeriod(days);
    setMessage('');
  };
  async function exportSummary() {
    try {
      const summary = await dependencies.exportReport(await storage.persistent);
      console.info('[BannerTV service health]', JSON.stringify(summary));
      setMessage('Both reports exported to the local TV console.');
    } catch {
      setMessage('Could not export. Try again.');
    }
  }
  useEffect(() => {
    let current = true;
    async function read() {
      const [snapshot, persistent] = await Promise.all([
        dependencies.snapshot(period),
        storage.persistent,
      ]);
      if (current) setReport({ ...snapshot, volatile: !persistent || snapshot.volatile });
    }
    void read();
    const timer = setInterval(() => void read(), 5000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [revision, period]);
  if (!report) return <p>Reading service history…</p>;
  const attempts = report.rows.reduce((n, row) => n + row.attempts, 0);
  return (
    <section className={styles.report} aria-label="Service health">
      <div className={styles.top}>
        <h2>Service health</h2>
        <span>
          {attempts} lookups ·{' '}
          {period
            ? report.start + ' – ' + report.end + ' UTC'
            : report.days +
              ' active ' +
              (report.days === 1 ? 'day' : 'days') +
              ' in the last ' +
              DAYS}{' '}
          · {report.volatile ? 'Storage unavailable · session only' : 'This TV only'}
        </span>
      </div>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Service</th>
            <th>Lookups</th>
            <th>Answered</th>
            <th>Empty</th>
            <th>Errors</th>
            <th>Timeouts</th>
            <th>Median</th>
            <th>95th pct.</th>
            <th>{period ? 'Days sampled' : 'Last result'}</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => {
            const errors = row.attempts - row.answered;
            const bad = row.last && row.last !== 'empty' && row.last !== 'ok';
            const pct =
              errors === 0 ? '100' : Math.min(99.9, (100 * row.answered) / row.attempts).toFixed(1);
            return (
              <tr key={row.service}>
                <th scope="row">{SERVICES[row.service]}</th>
                <td>{row.attempts}</td>
                <td>{row.attempts ? pct + '%' : '—'}</td>
                <td>{row.attempts ? row.empty : '—'}</td>
                <td className={errors ? styles.issue : undefined}>{row.attempts ? errors : '—'}</td>
                <td>{row.attempts ? row.timeout : '—'}</td>
                <td>{latency(row.p50)}</td>
                <td>{latency(row.p95)}</td>
                {period ? (
                  <td className={row.days ? styles.answer : styles.none}>
                    {row.days} of {period} days
                  </td>
                ) : (
                  <td className={bad ? styles.issue : row.last ? styles.answer : styles.none}>
                    {row.last ? labels[row.last] : 'No samples'}
                    {row.at !== undefined && <span> · {age(row.at)}</span>}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>
        Answered includes empty results. Errors include timeouts, rate limits and denied requests.
      </p>
      <p>
        {period
          ? 'Excludes today and each service’s first day. Days without lookups provide no evidence.'
          : 'Times include waiting and retries. Cache hits and diagnostic checks are excluded.'}
      </p>
      <div className={styles.windows}>
        <Button
          focusKey="health-live"
          onArrowPress={windowArrow(0)}
          label="Live"
          variant={!period ? 'primary' : 'secondary'}
          onPress={() => select()}
        />
        <Button
          focusKey="health-14"
          onArrowPress={windowArrow(1)}
          label="14 days"
          variant={period === 14 ? 'primary' : 'secondary'}
          onPress={() => select(14)}
        />
        <Button
          focusKey="health-30"
          onArrowPress={windowArrow(2)}
          label="30 days"
          variant={period === 30 ? 'primary' : 'secondary'}
          onPress={() => select(30)}
        />
        <Button
          focusKey="health-export"
          onArrowPress={windowArrow(3)}
          label="Export to console"
          onPress={() => void exportSummary()}
        />
      </div>
      <p role="status">{message}</p>
    </section>
  );
}
