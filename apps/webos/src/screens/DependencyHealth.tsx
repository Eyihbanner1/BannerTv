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
    if (direction !== 'up' && direction !== 'down') return true;
    const next = periods[index + (direction === 'down' ? 1 : -1)];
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

/** Existing, local aggregates only. Reading this overview issues no network requests. */
export function ServiceOverview({ revision }: { revision: number }) {
  const [report, setReport] = useState<HealthSnapshot>();
  const [failed, setFailed] = useState(false);
  const comparisons = useSyncExternalStore(trials.subscribe, trials.get);
  useEffect(() => {
    let mounted = true;
    void dependencies.snapshot().then(
      (value) => {
        if (mounted) {
          setFailed(false);
          setReport(value);
        }
      },
      () => {
        if (mounted) setFailed(true);
      },
    );
    return () => {
      mounted = false;
    };
  }, [revision]);
  const icons = [
    'M3 12h5l3-8 4 16 3-8h3',
    'M3 6h18v12H3zM7 10h10M7 14h5',
    'M3 12a9 9 0 1 0 3-7L3 9m0-5v5h5m4-2v6l4 2',
    'M3 5h18v14H3zM6 11h3m3 0h6M6 15h7m3 0h2',
    'M5 5l11 7L5 19zM19 5v14',
  ];
  const groups = [
    ['Catalogue', 'catalog', 'title'],
    ['Title information', 'tmdb', 'search'],
    ['History', 'trakt'],
    ['Subtitles', 'open', 'subdl'],
    ['Skip timings', 'intro'],
  ];
  return (
    <section className={styles.overview} aria-label="Service summary">
      <p>
        Local samples ·{' '}
        {comparisons.flagsError || !comparisons.ready
          ? 'Comparison settings unavailable'
          : comparisons.enabled.length
            ? comparisons.enabled.length + ' comparisons on'
            : 'Comparisons off'}
      </p>
      {groups.map(([name, ...keys], index) => {
        const samples = report?.rows.filter((row) => keys.includes(row.service)) ?? [];
        const attempts = samples.reduce((total, row) => total + row.attempts, 0);
        const answers = samples.reduce((total, row) => total + row.answered, 0);
        return (
          <div key={name}>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="1.6"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={icons[index]} />
            </svg>
            <b>{name}</b>
            <small>
              {samples
                .map((row) => SERVICES[row.service].split(' · ')[0])
                .filter((v, i, list) => list.indexOf(v) === i)
                .join(' / ')}
            </small>
            <strong data-answered={(!!attempts && answers === attempts) || undefined}>
              {failed
                ? 'Unavailable'
                : !report
                  ? 'Reading…'
                  : attempts
                    ? answers + ' / ' + attempts + ' answered'
                    : 'No samples'}
            </strong>
          </div>
        );
      })}
    </section>
  );
}

export function DependencyHealth({
  revision,
  compact = false,
  refresh,
}: {
  revision: number;
  compact?: boolean;
  refresh?: () => void;
}) {
  const [details, showDetails] = useState(!compact);

  const [report, setReport] = useState<HealthSnapshot>();
  const [period, setPeriod] = useState<WindowDays>();
  const [message, setMessage] = useState('');
  const select = (days?: WindowDays) => {
    showDetails(true);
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
  if (!details) {
    const answered = report.rows.reduce((n, r) => n + r.answered, 0);
    const empty = report.rows.reduce((n, r) => n + r.empty, 0);
    const timeouts = report.rows.reduce((n, r) => n + r.timeout, 0);
    const options = [
      ['health-live', 'Live', attempts ? attempts + ' lookups' : 'No samples'],
      ['health-14', '14 days', '›'],
      ['health-30', '30 days', '›'],
      ['health-answered', 'Answered · Empty', attempts ? answered + ' · ' + empty : '—'],
      [
        'health-errors',
        'Errors · Timeouts',
        attempts ? attempts - answered + ' · ' + timeouts : '—',
      ],
      ['health-latency', 'Median · 95th percentile', 'By service'],
      ['health-refresh', 'Refresh', ''],
      ['health-export', 'Export to console', ''],
    ] as const;
    return (
      <section className={styles.summary} aria-label="Service health">
        {options.map(([key, label, value]) => (
          <Button
            key={key}
            focusKey={key}
            label={value ? label + ', ' + value : label}
            onPress={() => {
              if (key === 'health-export') {
                void exportSummary();
                return;
              }
              if (key === 'health-refresh') {
                refresh?.();
                return;
              }
              if (key !== 'health-14' && key !== 'health-30') void setFocus('health-live');
              select(key === 'health-14' ? 14 : key === 'health-30' ? 30 : undefined);
            }}
          >
            <span>{label}</span>
            <span>{value}</span>
          </Button>
        ))}
        <p role="status">{message}</p>
      </section>
    );
  }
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
