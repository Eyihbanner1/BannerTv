import { doesFocusableExist, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { CoverRail } from '../components/CoverRail';
import { SPEED_KINDS, type SpeedResults } from '@bannertv/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { push } from '../app/router';
import { useScreenFocus } from '../app/use-screen-focus';
import { Button } from '../components/Button';
import { firstFrameEngine, scorecard, speedMemory } from '../data/playback';
import { checkSkipTimings } from '../data/skips';
import { trials } from '../data/trials';
import {
  collectDiagnostics,
  type DiagnosticRow,
  type DiagnosticSection,
} from '../platform/diagnostics';
import { formatClock } from '../player/media';
import { playRows, scorecardRows } from '../player/scorecard-rows';
import { recentSubtitleTraces, subtitleTraceRows } from '../player/subtitle-trace';
import { DependencyHealth, LocalTrials, ServiceOverview } from './DependencyHealth';
import screenStyles from './Screen.module.css';
import styles from './DiagnosticsScreen.module.css';

// Sections per column, so the whole report fits on one 1920x1080 screen: the TV, the skip
// timings and the newest play's subtitles in the middle, the Lab's speeds under the media.
const COLUMNS = [
  [0, 1],
  [2, 6, 5],
  [3, 4],
];

/** The scorecard page: the averages, then the newest plays across the two columns beside them. */
const PLAYS_COLUMNS = [[0], [1]];

const CHECKING = 'checking…';

/** What the Lab's speed test settled for each kind of stream, and when. */
function speedSection(results: SpeedResults): DiagnosticSection {
  const rows: DiagnosticRow[] = SPEED_KINDS.map((kind) => {
    const result = results[kind];
    if (!result) return [kind, 'not tested'];
    const passed =
      result.rates.length > 0 ? result.rates.map((rate) => `${rate}×`).join(', ') : 'none';
    const when = new Date(result.testedAt);
    const date = `${when.getDate()}/${when.getMonth() + 1} ${formatClock(result.testedAt)}`;
    return [
      kind,
      [passed, result.why, date, result.firmware].filter((part) => part !== undefined).join(' · '),
    ];
  });
  return { title: 'Playback speed (Lab)', rows };
}

/** Plays the scorecard page lists, one line each, so they fit on one 1920x1080 screen. */
const PLAYS_ON_PAGE = 25;

/**
 * The scorecard page: the averages against the targets, then the newest
 * plays, one line each. `all` lists every play kept, for the console.
 */
function scorecardSections(all = false): DiagnosticSection[] {
  const plays = scorecard.plays();
  const listed = all ? plays : plays.slice(0, PLAYS_ON_PAGE);
  const sections: DiagnosticSection[] = [
    { title: 'Playback scorecard', rows: scorecardRows(plays), stacked: true },
  ];
  if (listed.length > 0) {
    sections.push({
      title: listed.length < plays.length ? `Newest ${listed.length} plays` : 'Plays, newest first',
      rows: playRows(listed),
    });
  }
  return sections;
}

/**
 * Plays the Subtitles section shows on screen, newest first. Under a TV's
 * ten rows and the skip timings, its column has room for one, its label
 * starting the row; the console line carries every play kept.
 */
const PLAYS_ON_SCREEN = 1;

/**
 * The subtitles of the last few plays (or of the newest `shown`): whether
 * the video's hash was read, the files in each language, why the version
 * showing was chosen, and how long the first line took. Ids, counts and
 * times only, never a link.
 */
function subtitleSection(shown?: number): DiagnosticSection {
  const plays = recentSubtitleTraces();
  const rows = subtitleTraceRows(shown === undefined ? plays : plays.slice(0, shown));
  return { title: 'Subtitles', rows, stacked: true };
}

/**
 * Spike 1 and the device facts the later spikes need. The report also goes
 * to the console, so `pnpm tv:inspect` can copy it.
 */
export function DiagnosticsScreen() {
  const { t } = useTranslation();
  const [sections, setSections] = useState<DiagnosticSection[] | null>(null);
  // The device report, or how the plays on this screen went (the playback scorecard).
  const [page, setPage] = useState<'device' | 'plays' | 'health' | 'trials'>('device');
  const [overview, setOverview] = useState(true);
  const [offset, more] = useState(0);
  const [revision, setRevision] = useState(0);
  const [played, setPlayed] = useState<DiagnosticSection[] | null>(null);
  // Whether this screen reads IntroDB's skip timings, filled in once both
  // answer (up to a few seconds), so the rest of the report never waits on it.
  const [skipCheck, setSkipCheck] = useState({ direct: CHECKING, service: CHECKING });
  const checks = useRef(0);

  const refresh = useCallback(() => {
    const check = ++checks.current;
    void checkSkipTimings().then((result) => {
      if (check !== checks.current) return;
      console.info('[BannerTV diagnostics] skip timings:', JSON.stringify(result));
      setSkipCheck(result);
    });
    void Promise.all([collectDiagnostics(), speedMemory.load(), scorecard.load()]).then(
      ([report]) => {
        const speed = speedSection(speedMemory.results());
        const full = [...report, speed, subtitleSection(), ...scorecardSections(true)];
        console.info('[BannerTV diagnostics]', JSON.stringify(full, null, 2));
        setSections([...report, speed, subtitleSection(PLAYS_ON_SCREEN)]);
        setPlayed(scorecardSections());
      },
    );
  }, []);

  useEffect(refresh, [refresh]);
  const refreshAll = () => {
    if (page === 'health' || page === 'trials') {
      if (page === 'trials') trials.refresh();
      setRevision((value) => value + 1);
      return;
    }
    setRevision((value) => value + 1);
    setSkipCheck({ direct: CHECKING, service: CHECKING });
    refresh();
  };
  useScreenFocus('diagnostics-page');
  const skipSection: DiagnosticSection = {
    title: 'Skip timings',
    rows: [
      ['IntroDB itself', skipCheck.direct],
      ['Via BannerTV', skipCheck.service],
    ],
  };
  const shown = page === 'plays' ? played : sections && [...sections, skipSection];
  const latest = page === 'plays' && played?.[1] ? scorecard.plays()[0] : undefined;
  const pageSize = 7;
  const count = played?.[1]?.rows.length ?? 0;
  const base = offset < count ? offset : 0;
  const columns = page === 'plays' ? PLAYS_COLUMNS : COLUMNS;

  return (
    <div
      data-overview={(page === 'device' && overview) || undefined}
      data-report={page}
      className={[screenStyles.screen, styles.health, page !== 'device' && styles.secondary]
        .filter(Boolean)
        .join(' ')}
    >
      {page === 'device' ? (
        <h1 className={screenStyles.title}>{t('settings.diagnostics')}</h1>
      ) : (
        <h1 className={screenStyles.sideCover} data-testid="report-cover">
          <CoverRail />
          <small>Settings &amp; support</small>
          {page === 'plays'
            ? 'Playback reports'
            : page === 'health'
              ? 'Service health'
              : 'Local comparisons'}
        </h1>
      )}
      <div className={styles.actions}>
        {page === 'device' && !overview && (
          <Button
            focusKey="diagnostics-view"
            label="Service summary"
            onPress={() => {
              void setFocus('diagnostics-page');
              setOverview(true);
            }}
          />
        )}
        <Button
          focusKey="diagnostics-health"
          onArrowPress={(direction) => {
            if (page !== 'device' || !overview) return true;
            if (direction === 'down') void setFocus('diagnostics-page');
            return false;
          }}
          label={
            overview && page === 'device'
              ? 'Services'
              : t(page === 'health' ? 'diagnostics.device' : 'diagnostics.dependencies')
          }
          onPress={() => {
            if (page === 'health') setOverview(false);
            setPage(page === 'health' ? 'device' : 'health');
          }}
        />
        <Button
          focusKey="diagnostics-page"
          onArrowPress={(direction) => {
            if (page !== 'device' || !overview || direction !== 'up') return true;
            void setFocus('diagnostics-health');
            return false;
          }}
          label={
            page === 'device' && overview
              ? 'Plays'
              : t(
                  page === 'plays' || page === 'trials'
                    ? 'diagnostics.device'
                    : page === 'health'
                      ? 'diagnostics.trials'
                      : 'diagnostics.plays',
                )
          }
          onPress={() =>
            setPage(page === 'health' ? 'trials' : page === 'device' ? 'plays' : 'device')
          }
        />
        {page === 'device' && overview && (
          <>
            <Button
              focusKey="diagnostics-compare"
              label="Comparisons"
              onPress={() => {
                void setFocus('diagnostics-page');
                setPage('trials');
              }}
            />
            <Button focusKey="diagnostics-lab" label="Lab" onPress={() => push({ name: 'lab' })} />
          </>
        )}
        {page === 'plays' && count > pageSize && (
          <Button
            focusKey="plays-more"
            onPress={() => more(base + pageSize >= count ? 0 : base + pageSize)}
            label={base + pageSize >= count ? 'First plays' : 'More plays'}
          />
        )}
        {!(page === 'device' && overview) && (
          <Button
            focusKey="diagnostics-refresh"
            onArrowPress={(direction) => {
              if (direction !== 'down' || page !== 'health' || !doesFocusableExist('health-live'))
                return true;
              void setFocus('health-live');
              return false;
            }}
            label={t('diagnostics.refresh')}
            onPress={refreshAll}
          />
        )}
      </div>
      {page === 'device' && overview ? (
        <ServiceOverview revision={revision} />
      ) : page === 'trials' ? (
        <LocalTrials />
      ) : page === 'health' ? (
        <DependencyHealth revision={revision} compact={overview} refresh={refreshAll} />
      ) : page === 'plays' && !latest && overview ? (
        <div className={styles.emptyReport}>
          {['Recent plays', 'Player engine', 'Startup', 'Buffering', 'Video and audio tracks'].map(
            (key, index) => (
              <div key={key}>
                <span>{key}</span>
                <span>{index ? '—' : 'No plays yet'}</span>
              </div>
            ),
          )}
          <Button focusKey="plays-refresh" label={t('diagnostics.refresh')} onPress={refreshAll} />
        </div>
      ) : shown === null ? (
        <p className={screenStyles.lead}>{t('diagnostics.loading')}</p>
      ) : (
        <div
          className={styles.columns}
          data-records={(page === 'plays' && shown.length > 1) || undefined}
        >
          {latest && (
            <div className={styles.recent}>
              <div className={screenStyles.slot}>
                Recent plays<span>{count} on this TV</span>
              </div>
              <div data-testid="play-engine" className={screenStyles.slot}>
                Player engine<span>{firstFrameEngine(latest.at) ?? 'Not recorded'}</span>
              </div>
              <div data-testid="play-start" className={screenStyles.slot}>
                Startup
                <span>
                  {latest.startMs === undefined
                    ? 'No picture'
                    : (latest.startMs / 1000).toFixed(2) + ' s'}
                </span>
              </div>
            </div>
          )}
          {columns.map((indexes, position) => (
            <div
              key={indexes.join()}
              className={page === 'plays' && position > 0 ? styles.wide : styles.column}
            >
              {indexes.map((index) => {
                const section = shown[index];
                if (!section) return null;
                return (
                  <section key={section.title} className={styles.section}>
                    <h2 className={styles.heading}>{section.title}</h2>
                    {(latest && position > 0
                      ? section.rows.slice(base, base + pageSize)
                      : section.rows
                    ).map(([label, value], row) => (
                      <div
                        key={`${row}-${label}`}
                        data-testid={
                          page === 'plays' && position === 0 ? 'play-summary' : undefined
                        }
                        className={
                          section.stacked
                            ? styles.stacked
                            : page === 'plays'
                              ? styles.play
                              : styles.row
                        }
                      >
                        <span className={styles.label}>{label}</span>
                        <span className={styles.value}>{value}</span>
                      </div>
                    ))}
                  </section>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
