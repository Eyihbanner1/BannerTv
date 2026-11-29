import { describe, expect, it } from 'vitest';
import { applyTuning, changedTuning, parseTuning, TUNING_DEFAULTS } from './tuning';

describe('TUNING_DEFAULTS', () => {
  it('sets the defaults used without a local override', () => {
    expect(TUNING_DEFAULTS).toEqual({
      motion: 'jump',
      screenMotion: 'jump',
      zoom: 'instant',
      heroDelayMs: 250,
      heroBusyMs: 800,
      heroArt: 'medium',
      wideArt: 'medium',
      heroPan: false,
      rowsAround: 2,
      overscan: 2,
      decoding: 'auto',
      mips: false,
      homeLayer: false,
      decodeAhead: true,
      heroFade: false,
      marks: false,
      meter: false,
      idbPrune: 'open',
      idbRelaxed: false,
      matcherAt: 'launch',
      prefetchRestMs: 1500,
      settleAfterFirstMs: 2000,
      playFirst: false,
      metadataTimeoutMs: 8000,
      aheadMode: 'decode',
      aheadOversize: 1.5,
      gridAhead: false,
    });
  });
});

describe('parseTuning', () => {
  it('uses the defaults when nothing is stored or it is unreadable', () => {
    expect(parseTuning(null)).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('not json')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('"jump"')).toEqual(TUNING_DEFAULTS);
  });

  it('takes valid switches and keeps the default for the rest', () => {
    expect(
      parseTuning(
        '{"motion":"slide","screenMotion":"slide","heroDelayMs":600,"heroBusyMs":250,"heroArt":"large","wideArt":"small","heroPan":true,"decoding":"async","mips":true,"homeLayer":true,"decodeAhead":false,"heroFade":true,"marks":true,"meter":true}',
      ),
    ).toEqual({
      ...TUNING_DEFAULTS,
      motion: 'slide',
      screenMotion: 'slide',
      heroDelayMs: 600,
      heroBusyMs: 250,
      heroArt: 'large',
      wideArt: 'small',
      heroPan: true,
      decoding: 'async',
      mips: true,
      homeLayer: true,
      decodeAhead: false,
      heroFade: true,
      marks: true,
      meter: true,
    });
  });

  it('reads the switches for starting playback', () => {
    expect(parseTuning('{"prefetchRestMs":500}')).toEqual({
      ...TUNING_DEFAULTS,
      prefetchRestMs: 500,
    });
    // No rest at all is a choice too.
    expect(parseTuning('{"prefetchRestMs":0}').prefetchRestMs).toBe(0);
    expect(parseTuning('{"prefetchRestMs":-1}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"prefetchRestMs":60000}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"prefetchRestMs":"500"}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"settleAfterFirstMs":1000}').settleAfterFirstMs).toBe(1000);
    expect(parseTuning('{"settleAfterFirstMs":0}').settleAfterFirstMs).toBe(0);
    expect(parseTuning('{"settleAfterFirstMs":-1}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"settleAfterFirstMs":true}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"playFirst":true}').playFirst).toBe(true);
    expect(parseTuning('{"playFirst":1}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"metadataTimeoutMs":12000}').metadataTimeoutMs).toBe(12000);
    expect(parseTuning('{"metadataTimeoutMs":0}').metadataTimeoutMs).toBe(0);
    expect(parseTuning('{"metadataTimeoutMs":60000}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"metadataTimeoutMs":-1}')).toEqual(TUNING_DEFAULTS);
  });

  it('takes the second round of decoding-ahead switches', () => {
    expect(parseTuning('{"aheadMode":"raster","aheadOversize":2,"gridAhead":true}')).toEqual({
      ...TUNING_DEFAULTS,
      aheadMode: 'raster',
      aheadOversize: 2,
      gridAhead: true,
    });
    expect(parseTuning('{"aheadOversize":1.5}')).toEqual(TUNING_DEFAULTS);
    // Stored before these switches came, decodeAhead keeps its meaning.
    expect(parseTuning('{"decodeAhead":false}')).toEqual({
      ...TUNING_DEFAULTS,
      decodeAhead: false,
    });
  });

  it('ignores values out of range or of the wrong kind', () => {
    const value = parseTuning(
      '{"motion":"fly","screenMotion":"layer","zoom":1,"heroDelayMs":-5,"heroBusyMs":9999,"heroArt":"small","wideArt":"large","rowsAround":"3","overscan":99,"heroPan":"no","decoding":"sync","mips":0,"homeLayer":1,"decodeAhead":"yes","heroFade":null,"marks":[],"meter":"on"}',
    );
    expect(value).toEqual(TUNING_DEFAULTS);
    // Every row and tile beside focus is always drawn, so 0 would mean nothing.
    expect(parseTuning('{"rowsAround":0,"overscan":0}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"aheadMode":"upload"}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"aheadMode":true}')).toEqual(TUNING_DEFAULTS);
    // Only the two rules there are: 1.5 times the width, or the browser's.
    expect(parseTuning('{"aheadOversize":3}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"aheadOversize":"2"}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"gridAhead":"yes"}')).toEqual(TUNING_DEFAULTS);
  });
});

describe('changedTuning', () => {
  it('lists only the switches that differ from the defaults', () => {
    expect(changedTuning({ ...TUNING_DEFAULTS })).toEqual({});
    expect(changedTuning({ ...TUNING_DEFAULTS, zoom: 'off', overscan: 1 })).toEqual({
      zoom: 'off',
      overscan: 1,
    });
  });
});

describe('applyTuning', () => {
  function classesFor(value: Parameters<typeof applyTuning>[1]): string[] {
    const classes: string[] = [];
    const root = {
      classList: { add: (name: string) => classes.push(name) },
    } as unknown as HTMLElement;
    applyTuning(root, value);
    return classes;
  }

  it('adds a class for each CSS switch away from what the stylesheets draw', () => {
    expect(classesFor({ ...TUNING_DEFAULTS })).toEqual([
      'tune-motion-jump',
      'tune-zoom-instant',
      'tune-no-pan',
      'tune-no-mips',
      'tune-no-hero-fade',
      'tune-screens-jump',
    ]);
    expect(classesFor({ ...TUNING_DEFAULTS, motion: 'layer', zoom: 'off' })).toEqual([
      'tune-motion-layer',
      'tune-zoom-off',
      'tune-no-pan',
      'tune-no-mips',
      'tune-no-hero-fade',
      'tune-screens-jump',
    ]);
    expect(classesFor({ ...TUNING_DEFAULTS, homeLayer: true, heroFade: true })).toEqual([
      'tune-motion-jump',
      'tune-zoom-instant',
      'tune-no-pan',
      'tune-no-mips',
      'tune-home-layer',
      'tune-screens-jump',
    ]);
    // Switches that work in code add no class.
    expect(
      classesFor({
        ...TUNING_DEFAULTS,
        decodeAhead: false,
        marks: true,
        meter: true,
        prefetchRestMs: 500,
        settleAfterFirstMs: 1000,
        playFirst: true,
        metadataTimeoutMs: 12000,
      }),
    ).toEqual(classesFor({ ...TUNING_DEFAULTS }));
    expect(
      classesFor({ ...TUNING_DEFAULTS, decodeAhead: false, marks: true, meter: true }),
    ).toEqual(classesFor({ ...TUNING_DEFAULTS }));
    expect(
      classesFor({ ...TUNING_DEFAULTS, aheadMode: 'raster', aheadOversize: 2, gridAhead: true }),
    ).toEqual(classesFor({ ...TUNING_DEFAULTS }));
    expect(
      classesFor({
        ...TUNING_DEFAULTS,
        motion: 'slide',
        screenMotion: 'slide',
        zoom: 'animate',
        heroPan: true,
        mips: true,
        heroFade: true,
      }),
    ).toEqual([]);
  });
});

// Launch switches.
describe('the launch switches', () => {
  it('default to what shipped before them', () => {
    expect(TUNING_DEFAULTS.idbPrune).toBe('open');
    expect(TUNING_DEFAULTS.idbRelaxed).toBe(false);
    expect(TUNING_DEFAULTS.matcherAt).toBe('launch');
  });

  it('take valid values and keep the default for the rest', () => {
    expect(parseTuning('{"idbPrune":"later"}')).toEqual({ ...TUNING_DEFAULTS, idbPrune: 'later' });
    expect(parseTuning('{"idbPrune":"never"}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"idbPrune":true}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"idbRelaxed":true}')).toEqual({ ...TUNING_DEFAULTS, idbRelaxed: true });
    expect(parseTuning('{"idbRelaxed":"yes"}')).toEqual(TUNING_DEFAULTS);
    expect(parseTuning('{"matcherAt":"idle"}')).toEqual({ ...TUNING_DEFAULTS, matcherAt: 'idle' });
    expect(parseTuning('{"matcherAt":"later"}')).toEqual(TUNING_DEFAULTS);
  });

  it('are listed when changed', () => {
    expect(changedTuning({ ...TUNING_DEFAULTS, idbPrune: 'later', idbRelaxed: true })).toEqual({
      idbPrune: 'later',
      idbRelaxed: true,
    });
  });
});
