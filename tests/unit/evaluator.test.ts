import { describe, expect, it } from 'vitest';
import { createDefaultNotifications, DEFAULT_THRESHOLD_REPORTS } from '../../electron/core/catalog';
import {
  createInitialServiceState,
  evaluateError,
  evaluateSample,
  formatAlertTemplate,
  isWithinQuietHours,
} from '../../electron/core/evaluator';
import { ProviderSample, ServiceMonitor } from '../../electron/core/types';

function makeService(overrides: Partial<ServiceMonitor> = {}): ServiceMonitor {
  return {
    id: 'svc-test',
    name: 'Orange PL',
    category: 'Telekomy',
    providerType: 'simulator',
    enabled: true,
    muted: false,
    pollIntervalSec: 60,
    unitLabel: 'zgłoszeń',
    providerConfig: {},
    threshold: {
      ...DEFAULT_THRESHOLD_REPORTS,
      warningValue: 50,
      criticalValue: 150,
      warningRatio: 2.5,
      criticalRatio: 4.5,
      minReportsForRatio: 15,
      hysteresisPolls: 2,
      cooldownSec: 300,
      alertOnProviderStatus: true,
    },
    ...overrides,
  };
}

function makeSample(overrides: Partial<ProviderSample> = {}): ProviderSample {
  return {
    currentValue: 10,
    baselineValue: 10,
    providerStatus: 'none',
    message: 'OK',
    indicators: [],
    checkedAt: '2026-11-26T12:00:00.000Z',
    ...overrides,
  };
}

describe('Evaluator — progi, ratio, histereza, cooldown i cisza nocna', () => {
  it('utrzymuje status OK poniżej progu bez generowania alertu', () => {
    const svc = makeService();
    const notif = createDefaultNotifications();
    const res = evaluateSample(svc, undefined, makeSample({ currentValue: 18, baselineValue: 15 }), notif, 1_000_000);

    expect(res.nextState.status).toBe('ok');
    expect(res.alert).toBeNull();
    expect(res.shouldNotify).toBe(false);
  });

  it('wyzwala alert warning przy przekroczeniu limitu ostrzegawczego i eskaluje natychmiast do critical mimo cooldownu', () => {
    const svc = makeService();
    const notif = createDefaultNotifications();

    const r1 = evaluateSample(svc, undefined, makeSample({ currentValue: 65, baselineValue: 30 }), notif, 1_000_000);
    expect(r1.nextState.status).toBe('warning');
    expect(r1.alert?.severity).toBe('warning');
    expect(r1.shouldNotify).toBe(true);

    // Same severity within cooldown -> suppressed
    const r2 = evaluateSample(svc, r1.nextState, makeSample({ currentValue: 70, baselineValue: 30 }), notif, 1_050_000);
    expect(r2.nextState.status).toBe('warning');
    expect(r2.alert).toBeNull();

    // Escalation to critical within cooldown -> MUST fire immediately!
    const r3 = evaluateSample(svc, r2.nextState, makeSample({ currentValue: 210, baselineValue: 30 }), notif, 1_060_000);
    expect(r3.nextState.status).toBe('critical');
    expect(r3.alert?.severity).toBe('critical');
    expect(r3.shouldNotify).toBe(true);
  });

  it('respektuje minReportsForRatio aby uniknąć fałszywych alarmów na małych liczbach (np. 1 -> 5)', () => {
    const svc = makeService({
      threshold: {
        ...DEFAULT_THRESHOLD_REPORTS,
        mode: 'ratio',
        warningRatio: 3.0,
        criticalRatio: 5.0,
        minReportsForRatio: 15,
      },
    });
    const notif = createDefaultNotifications();

    const lowNoise = evaluateSample(svc, undefined, makeSample({ currentValue: 8, baselineValue: 1 }), notif, 1_000_000);
    expect(lowNoise.nextState.status).toBe('ok');
    expect(lowNoise.alert).toBeNull();

    const realSpike = evaluateSample(svc, lowNoise.nextState, makeSample({ currentValue: 25, baselineValue: 5 }), notif, 1_010_000);
    expect(realSpike.nextState.status).toBe('critical');
    expect(realSpike.alert?.severity).toBe('critical');
  });

  it('wymaga N normalnych sprawdzeń (histereza) zanim wygasi alert i wyśle powiadomienie recovery', () => {
    const svc = makeService({
      threshold: { ...DEFAULT_THRESHOLD_REPORTS, hysteresisPolls: 2 },
    });
    const notif = createDefaultNotifications();

    const spike = evaluateSample(svc, undefined, makeSample({ currentValue: 180, baselineValue: 20 }), notif, 1_000_000);
    expect(spike.nextState.status).toBe('critical');

    // First normal poll -> still critical due to hysteresis=2
    const norm1 = evaluateSample(svc, spike.nextState, makeSample({ currentValue: 15, baselineValue: 20 }), notif, 1_060_000);
    expect(norm1.nextState.status).toBe('critical');
    expect(norm1.nextState.consecutiveNormalPolls).toBe(1);
    expect(norm1.alert).toBeNull();

    // Second normal poll -> clears to OK and emits recovery alert!
    const norm2 = evaluateSample(svc, norm1.nextState, makeSample({ currentValue: 14, baselineValue: 20 }), notif, 1_120_000);
    expect(norm2.nextState.status).toBe('ok');
    expect(norm2.alert?.severity).toBe('recovery');
    expect(norm2.shouldNotify).toBe(true);
  });

  it('poprawnie obsługuje ciszę nocną przechodzącą przez północ oraz wyjątek dla alarmów krytycznych', () => {
    const quiet = { enabled: true, start: '22:00', end: '07:00', allowCriticalOverride: true };
    expect(isWithinQuietHours(quiet, new Date(2026, 10, 26, 23, 30))).toBe(true);
    expect(isWithinQuietHours(quiet, new Date(2026, 10, 26, 3, 15))).toBe(true);
    expect(isWithinQuietHours(quiet, new Date(2026, 10, 26, 14, 0))).toBe(false);

    const svc = makeService();
    const notif = { ...createDefaultNotifications(), quietHours: quiet };
    const nightMs = new Date(2026, 10, 26, 23, 30).getTime();

    const warn = evaluateSample(svc, undefined, makeSample({ currentValue: 65, baselineValue: 30 }), notif, nightMs);
    expect(warn.alert?.severity).toBe('warning');
    expect(warn.shouldNotify).toBe(false);

    const crit = evaluateSample(svc, warn.nextState, makeSample({ currentValue: 200, baselineValue: 30 }), notif, nightMs + 1000);
    expect(crit.alert?.severity).toBe('critical');
    expect(crit.shouldNotify).toBe(true);
  });

  it('wycisza powiadomienia przy trybie DND lub wyciszonej usłudze', () => {
    const mutedSvc = makeService({ muted: true });
    const notif = createDefaultNotifications();
    const res = evaluateSample(mutedSvc, undefined, makeSample({ currentValue: 250, baselineValue: 20 }), notif, 1_000_000);
    expect(res.alert?.severity).toBe('critical');
    expect(res.shouldNotify).toBe(false);

    const normalSvc = makeService({ muted: false });
    const dndRes = evaluateSample(
      normalSvc,
      undefined,
      makeSample({ currentValue: 250, baselineValue: 20 }),
      { ...notif, dndActive: true },
      1_000_000,
    );
    expect(dndRes.shouldNotify).toBe(false);
  });

  it('formatuje szablony powiadomień z dynamicznymi zmiennymi', () => {
    const out = formatAlertTemplate('{severityEmoji} {service}: {value} {unit} (limit {threshold}, {ratio}x)', {
      service: 'GitHub',
      value: 190,
      threshold: 150,
      baseline: 20,
      ratio: 9.5,
      unit: 'zgłoszeń',
      status: 'critical',
      severity: 'critical',
      reasons: ['Test'],
      timestamp: '2026-11-26T12:00:00.000Z',
    });
    expect(out).toBe('🔴 GitHub: 190 zgłoszeń (limit 150, 9.5x)');
  });

  it('obsługuje błędy połączenia i opcjonalne alertowanie o błędach', () => {
    const svc = makeService();
    const prev = createInitialServiceState(svc.id);
    const notif = { ...createDefaultNotifications(), notifyOnError: true };
    const res = evaluateError(svc, prev, 'ETIMEDOUT', notif, 1_000_000);
    expect(res.nextState.status).toBe('error');
    expect(res.alert?.severity).toBe('error');
    expect(res.shouldNotify).toBe(true);
  });
});
