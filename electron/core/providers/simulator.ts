import { MetricPoint, ProviderSample, ServiceIndicator, ServiceMonitor } from '../types';
import { ProviderContext, ServiceProvider } from './base';

interface SimState {
  history: MetricPoint[];
  injectedMultiplier: number;
  tickCount: number;
}

const INDICATOR_TEMPLATES: Record<string, string[]> = {
  'Telekomy PL': ['Brak sygnału / sieć komórkowa', 'Internet stacjonarny', 'Całkowity brak usług'],
  'Bankowość PL': ['Aplikacja mobilna', 'Logowanie i autoryzacja', 'Przelewy / BLIK'],
  'E-commerce PL': ['Strona WWW', 'Koszyk i płatności', 'Aplikacja mobilna'],
  Gaming: ['Logowanie do serwera', 'Rozgrywka online', 'Sklep / połączenie'],
  default: ['Połączenie z serwerem', 'Aplikacja mobilna', 'Strona internetowa'],
};

export class SimulatorProvider implements ServiceProvider {
  private states = new Map<string, SimState>();

  injectSpike(serviceId: string, multiplier = 6): void {
    const existing = this.states.get(serviceId);
    if (existing) {
      existing.injectedMultiplier = Math.max(1, multiplier);
    } else {
      this.states.set(serviceId, {
        history: [],
        injectedMultiplier: Math.max(1, multiplier),
        tickCount: 0,
      });
    }
  }

  clearSpike(serviceId: string): void {
    const existing = this.states.get(serviceId);
    if (existing) {
      existing.injectedMultiplier = 1;
    }
  }

  async fetchSample(service: ServiceMonitor, _ctx: ProviderContext): Promise<ProviderSample> {
    const baseLine = Math.max(2, service.providerConfig.simBaseLine ?? 18);
    const volatility = Math.min(0.8, Math.max(0.05, service.providerConfig.simVolatility ?? 0.25));
    const scenario = service.providerConfig.simScenario ?? 'calm';

    let sim = this.states.get(service.id);
    const now = Date.now();

    if (!sim || sim.history.length === 0) {
      const initialHistory: MetricPoint[] = [];
      for (let i = 31; i >= 1; i--) {
        const ts = new Date(now - i * 15 * 60_000);
        const diurnal = 0.72 + 0.45 * Math.sin(((ts.getHours() - 6) / 24) * Math.PI * 2);
        const b = Math.max(2, Math.round(baseLine * diurnal));
        const noise = 1 + (Math.random() - 0.5) * 2 * volatility;
        const val = Math.max(0, Math.round(b * noise));
        initialHistory.push({
          timestamp: ts.toISOString(),
          value: val,
          baseline: b,
        });
      }
      sim = {
        history: initialHistory,
        injectedMultiplier: sim?.injectedMultiplier ?? (scenario === 'outage' ? 7 : 1),
        tickCount: 0,
      };
      this.states.set(service.id, sim);
    }

    sim.tickCount += 1;
    const nowDate = new Date(now);
    const diurnal = 0.75 + 0.4 * Math.sin(((nowDate.getHours() - 6) / 24) * Math.PI * 2);
    const currentBaseline = Math.max(2, Math.round(baseLine * diurnal));

    let scenarioMultiplier = 1;
    if (scenario === 'wave') {
      scenarioMultiplier = 1 + 0.55 * Math.max(0, Math.sin(sim.tickCount * 0.7));
    } else if (scenario === 'noisy') {
      scenarioMultiplier = 0.75 + Math.random() * 1.1;
    } else if (scenario === 'outage') {
      scenarioMultiplier = 6.5;
    }

    const jitter = 1 + (Math.random() - 0.5) * 2 * volatility;
    const effectiveMult = Math.max(scenarioMultiplier, sim.injectedMultiplier);
    const currentValue = Math.max(0, Math.round(currentBaseline * effectiveMult * jitter));

    const point: MetricPoint = {
      timestamp: nowDate.toISOString(),
      value: currentValue,
      baseline: currentBaseline,
    };

    sim.history = [...sim.history.slice(-47), point];

    const ratio = currentBaseline > 0 ? currentValue / currentBaseline : 0;
    let providerStatus: ProviderSample['providerStatus'] = 'none';
    if (ratio >= 4.5 || currentValue >= service.threshold.criticalValue) {
      providerStatus = 'critical';
    } else if (ratio >= 2.5 || currentValue >= service.threshold.warningValue) {
      providerStatus = 'minor';
    }

    const names = INDICATOR_TEMPLATES[service.category] ?? INDICATOR_TEMPLATES.default;
    const indicators: ServiceIndicator[] = [
      { name: names[0], percentage: 54 },
      { name: names[1], percentage: 31 },
      { name: names[2], percentage: 15 },
    ];

    const message =
      sim.injectedMultiplier > 1
        ? `Symulowany skok awarii (${sim.injectedMultiplier.toFixed(1)}×) — test aktywny`
        : providerStatus === 'none'
          ? 'Ruch zgłoszeń w normie (Symulator 24h)'
          : 'Podwyższona liczba zgłoszeń użytkowników (Symulator)';

    return {
      currentValue,
      baselineValue: currentBaseline,
      providerStatus,
      message,
      indicators,
      history: sim.history.slice(),
      checkedAt: nowDate.toISOString(),
    };
  }
}
