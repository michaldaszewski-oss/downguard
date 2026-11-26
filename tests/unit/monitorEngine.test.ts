import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MonitorEngine, MonitorEngineOptions } from '../../electron/core/monitorEngine';
import { ConfigStorage } from '../../electron/core/storage';
import { AlertEvent } from '../../electron/core/types';

const tempDirs: string[] = [];

function createEngine(options?: MonitorEngineOptions) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'downguard-engine-test-'));
  tempDirs.push(dir);
  const storage = new ConfigStorage(dir);
  const engine = new MonitorEngine(storage, undefined, options);
  return { engine, dir };
}

afterEach(() => {
  vi.useRealTimers();
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('MonitorEngine — pełny cykl monitorowania, alarmów i powrotu do normy', () => {
  it('wykrywa wstrzyknięty skok w symulatorze, emituje notify i wraca do normy z recovery', async () => {
    const { engine } = createEngine();
    const notified: AlertEvent[] = [];
    engine.on('notify', (alert: AlertEvent) => notified.push(alert));

    const simId = 'svc-orange-sim';
    const initial = await engine.pollService(simId);
    expect(initial?.status).toBe('ok');
    expect(notified).toHaveLength(0);

    // Trigger massive outage spike
    const spiked = await engine.injectSimulatorSpike(simId, 12);
    expect(spiked?.status).toBe('critical');
    expect(notified.some((a) => a.severity === 'critical' && a.serviceId === simId)).toBe(true);
    expect(engine.getOverallHealth()).toBe('critical');

    // Clear spike -> returns to OK and dispatches recovery alert
    const recovered = await engine.clearSimulatorSpike(simId);
    expect(recovered?.status).toBe('ok');
    expect(notified.some((a) => a.severity === 'recovery' && a.serviceId === simId)).toBe(true);

    // Acknowledge and clear alert history
    const firstAlertId = engine.getSnapshot().alerts[0].id;
    const afterAck = engine.acknowledgeAlert(firstAlertId);
    expect(afterAck.find((a) => a.id === firstAlertId)?.acknowledged).toBe(true);

    expect(engine.clearAlerts()).toHaveLength(0);
    engine.stop();
  });

  it('dodaje, edytuje i usuwa usługi oraz czyści ich wpisy w layoutach profili', () => {
    const { engine } = createEngine();
    const base = engine.getConfig().services[0];
    const customId = 'svc-custom-123';

    engine.addService({ ...base, id: customId, name: 'Play Test', enabled: false });
    expect(engine.getConfig().services.some((s) => s.id === customId)).toBe(true);
    expect(engine.getConfig().profiles[0].layout.widgets[customId]).toBeDefined();

    engine.deleteService(customId);
    expect(engine.getConfig().services.some((s) => s.id === customId)).toBe(false);
    expect(engine.getConfig().profiles[0].layout.widgets[customId]).toBeUndefined();
    engine.stop();
  });

  it('nie testuje czujek natychmiast po starcie i rozkłada start kolejnych czujek z odstępem >= 1 s', () => {
    vi.useFakeTimers();
    const { engine } = createEngine({ startupDelayMs: 5000, staggerDelayMs: 1500 });
    const enabledCount = engine.getConfig().services.filter((s) => s.enabled).length;
    expect(enabledCount).toBeGreaterThanOrEqual(3);

    const calls: Array<{ id: string; at: number }> = [];
    const startTime = Date.now();
    vi.spyOn(engine, 'pollService').mockImplementation(async (id: string) => {
      calls.push({ id, at: Date.now() - startTime });
      return null;
    });

    engine.start();

    // At t = 0 and t = 4900ms, NO service should be polled yet
    expect(calls).toHaveLength(0);
    vi.advanceTimersByTime(4900);
    expect(calls).toHaveLength(0);

    // At t = 5000ms -> exactly 1st service polled
    vi.advanceTimersByTime(100);
    expect(calls).toHaveLength(1);
    expect(calls[0].at).toBe(5000);

    // At t = 6400ms -> still only 1st service polled
    vi.advanceTimersByTime(1400);
    expect(calls).toHaveLength(1);

    // Advance enough for all initial enabled checks
    vi.advanceTimersByTime(enabledCount * 1500);
    expect(calls.length).toBeGreaterThanOrEqual(enabledCount);

    // Verify every consecutive initial check is separated by at least 1000ms (1500ms configured)
    for (let i = 1; i < enabledCount; i++) {
      const gap = calls[i].at - calls[i - 1].at;
      expect(gap).toBeGreaterThanOrEqual(1000);
    }

    engine.stop();
  });

  it('wymusza minimalny odstęp 1000 ms w pollAll() nawet gdy podano mniejszą wartość staggerDelayMs', async () => {
    vi.useFakeTimers();
    const { engine } = createEngine({ startupDelayMs: 3000, staggerDelayMs: 250 });
    const enabledCount = engine.getConfig().services.filter((s) => s.enabled).length;

    const timestamps: number[] = [];
    const t0 = Date.now();
    vi.spyOn(engine, 'pollService').mockImplementation(async () => {
      timestamps.push(Date.now() - t0);
      return null;
    });

    const promise = engine.pollAll();
    await vi.runAllTimersAsync();
    await promise;

    expect(timestamps).toHaveLength(enabledCount);
    for (let i = 1; i < timestamps.length; i++) {
      expect(timestamps[i] - timestamps[i - 1]).toBeGreaterThanOrEqual(1000);
    }
    engine.stop();
  });
});
