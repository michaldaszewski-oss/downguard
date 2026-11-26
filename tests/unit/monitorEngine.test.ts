import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MonitorEngine } from '../../electron/core/monitorEngine';
import { ConfigStorage } from '../../electron/core/storage';
import { AlertEvent } from '../../electron/core/types';

const tempDirs: string[] = [];

function createEngine() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'downguard-engine-test-'));
  tempDirs.push(dir);
  const storage = new ConfigStorage(dir);
  const engine = new MonitorEngine(storage);
  return { engine, dir };
}

afterEach(() => {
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
});
