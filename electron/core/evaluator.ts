import {
  AlertEvent,
  AlertSeverity,
  NotificationConfig,
  ProviderSample,
  QuietHoursConfig,
  ServiceHealthStatus,
  ServiceMonitor,
  ServiceState,
} from './types';

function makeId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface EvaluationResult {
  nextState: ServiceState;
  alert: AlertEvent | null;
  shouldNotify: boolean;
}

export function createInitialServiceState(serviceId: string): ServiceState {
  return {
    serviceId,
    status: 'unknown',
    currentValue: 0,
    baselineValue: 0,
    ratio: 0,
    providerStatus: 'none',
    message: 'Oczekuje na pierwsze sprawdzenie...',
    lastCheckedAt: null,
    lastChangedAt: null,
    lastError: null,
    indicators: [],
    history: [],
    consecutiveNormalPolls: 0,
    activeAlertSeverity: 'none',
    lastAlertSentAt: null,
    triggeredReasons: [],
  };
}

export function isWithinQuietHours(quiet: QuietHoursConfig, now: Date = new Date()): boolean {
  if (!quiet.enabled) return false;
  const parseTime = (hhmm: string): number => {
    const [h, m] = hhmm.split(':').map((n) => Number.parseInt(n, 10));
    if (Number.isNaN(h) || Number.isNaN(m)) return 0;
    return h * 60 + m;
  };
  const currentMin = now.getHours() * 60 + now.getMinutes();
  const startMin = parseTime(quiet.start);
  const endMin = parseTime(quiet.end);

  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }
  // Spans midnight (e.g. 22:00 -> 07:00)
  return currentMin >= startMin || currentMin < endMin;
}

export function formatAlertTemplate(
  template: string,
  vars: {
    service: string;
    value: number;
    threshold: number;
    baseline: number;
    ratio: number;
    unit: string;
    status: ServiceHealthStatus;
    severity: AlertSeverity;
    reasons: string[];
    timestamp: string;
  },
): string {
  const statusLabels: Record<AlertSeverity, string> = {
    critical: 'ALARM KRYTYCZNY',
    warning: 'OSTRZEŻENIE',
    recovery: 'POWRÓT DO NORMY',
    error: 'BŁĄD POBIERANIA',
  };
  const emojis: Record<AlertSeverity, string> = {
    critical: '🔴',
    warning: '🟠',
    recovery: '🟢',
    error: '⚠️',
  };

  const formattedTime = new Date(vars.timestamp).toLocaleTimeString('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const replacements: Record<string, string> = {
    '{service}': vars.service,
    '{value}': String(Math.round(vars.value * 100) / 100),
    '{threshold}': String(vars.threshold),
    '{baseline}': String(Math.round(vars.baseline * 100) / 100),
    '{ratio}': vars.ratio.toFixed(1),
    '{unit}': vars.unit,
    '{status}': vars.status,
    '{statusLabel}': statusLabels[vars.severity],
    '{severityEmoji}': emojis[vars.severity],
    '{time}': formattedTime,
    '{reasons}': vars.reasons.join('; '),
  };

  let out = template;
  for (const [token, val] of Object.entries(replacements)) {
    out = out.split(token).join(val);
  }
  return out.trim();
}

export function computeRatio(currentValue: number, baselineValue: number): number {
  if (baselineValue <= 0) {
    return currentValue > 0 ? Number(currentValue.toFixed(2)) : 0;
  }
  return Number((currentValue / baselineValue).toFixed(2));
}

export function evaluateSample(
  service: ServiceMonitor,
  prev: ServiceState | undefined,
  sample: ProviderSample,
  notificationConfig: NotificationConfig,
  nowMs: number = Date.now(),
): EvaluationResult {
  const previous = prev ?? createInitialServiceState(service.id);
  const { threshold } = service;
  const ratio = computeRatio(sample.currentValue, sample.baselineValue);

  let rawSeverity: 'none' | 'warning' | 'critical' = 'none';
  const reasons: string[] = [];

  const promote = (level: 'warning' | 'critical', reason: string) => {
    reasons.push(reason);
    if (level === 'critical' || rawSeverity === 'none') {
      rawSeverity = level;
    }
  };

  // 1. Absolute threshold evaluation
  if (threshold.mode === 'absolute' || threshold.mode === 'both') {
    if (sample.currentValue >= threshold.criticalValue && threshold.criticalValue > 0) {
      promote(
        'critical',
        `Przekroczono limit krytyczny (${sample.currentValue} ≥ ${threshold.criticalValue} ${service.unitLabel})`,
      );
    } else if (sample.currentValue >= threshold.warningValue && threshold.warningValue > 0) {
      promote(
        'warning',
        `Przekroczono limit ostrzegawczy (${sample.currentValue} ≥ ${threshold.warningValue} ${service.unitLabel})`,
      );
    }
  }

  // 2. Relative ratio vs baseline evaluation
  if (
    (threshold.mode === 'ratio' || threshold.mode === 'both') &&
    sample.baselineValue > 0 &&
    sample.currentValue >= threshold.minReportsForRatio
  ) {
    if (ratio >= threshold.criticalRatio && threshold.criticalRatio > 0) {
      promote('critical', `Skok ${ratio.toFixed(1)}× względem bazy (próg ${threshold.criticalRatio}×)`);
    } else if (ratio >= threshold.warningRatio && threshold.warningRatio > 0) {
      promote('warning', `Wzrost ${ratio.toFixed(1)}× względem bazy (próg ${threshold.warningRatio}×)`);
    }
  }

  // 3. Official provider status evaluation
  if (threshold.alertOnProviderStatus) {
    if (sample.providerStatus === 'critical' || sample.providerStatus === 'major') {
      promote('critical', `Status dostawcy: ${sample.providerStatus}`);
    } else if (sample.providerStatus === 'minor') {
      promote('warning', `Status dostawcy: ${sample.providerStatus}`);
    }
  }

  // Build updated history (keep up to 96 points = 24h @ 15min)
  let nextHistory = sample.history && sample.history.length > 0
    ? sample.history.slice(-96)
    : [
        ...previous.history,
        {
          timestamp: sample.checkedAt,
          value: sample.currentValue,
          baseline: sample.baselineValue,
        },
      ].slice(-96);

  // Ensure latest value is reflected at tail of history
  if (nextHistory.length === 0) {
    nextHistory = [
      {
        timestamp: sample.checkedAt,
        value: sample.currentValue,
        baseline: sample.baselineValue,
      },
    ];
  }

  // Hysteresis & alert state transition
  let nextActiveSeverity = previous.activeAlertSeverity;
  let consecutiveNormalPolls = previous.consecutiveNormalPolls;
  let alert: AlertEvent | null = null;
  let lastAlertSentAt = previous.lastAlertSentAt;
  const requiredClearPolls = Math.max(1, threshold.hysteresisPolls);

  if (rawSeverity !== 'none') {
    consecutiveNormalPolls = 0;
    const isEscalation =
      rawSeverity === 'critical' && previous.activeAlertSeverity === 'warning';
    const isNewAlert = previous.activeAlertSeverity === 'none';
    const cooldownElapsed =
      previous.lastAlertSentAt === null ||
      nowMs - previous.lastAlertSentAt >= threshold.cooldownSec * 1000;

    nextActiveSeverity =
      rawSeverity === 'critical'
        ? 'critical'
        : previous.activeAlertSeverity === 'critical'
          ? 'warning'
          : rawSeverity;

    if (isNewAlert || isEscalation || cooldownElapsed) {
      const relevantThreshold =
        rawSeverity === 'critical' ? threshold.criticalValue : threshold.warningValue;
      const vars = {
        service: service.name,
        value: sample.currentValue,
        threshold: relevantThreshold,
        baseline: sample.baselineValue,
        ratio,
        unit: service.unitLabel,
        status: rawSeverity as ServiceHealthStatus,
        severity: rawSeverity as AlertSeverity,
        reasons: reasons.length > 0 ? reasons : [sample.message],
        timestamp: sample.checkedAt,
      };
      alert = {
        id: makeId(),
        serviceId: service.id,
        serviceName: service.name,
        severity: rawSeverity,
        title: formatAlertTemplate(notificationConfig.titleTemplate, vars),
        message: formatAlertTemplate(notificationConfig.bodyTemplate, vars),
        value: sample.currentValue,
        threshold: relevantThreshold,
        baseline: sample.baselineValue,
        ratio,
        unitLabel: service.unitLabel,
        timestamp: sample.checkedAt,
        acknowledged: false,
        source: 'auto',
      };
      lastAlertSentAt = nowMs;
    }
  } else if (previous.activeAlertSeverity !== 'none') {
    consecutiveNormalPolls += 1;
    if (consecutiveNormalPolls >= requiredClearPolls) {
      nextActiveSeverity = 'none';
      consecutiveNormalPolls = 0;
      if (notificationConfig.notifyOnRecovery) {
        const vars = {
          service: service.name,
          value: sample.currentValue,
          threshold: threshold.warningValue,
          baseline: sample.baselineValue,
          ratio,
          unit: service.unitLabel,
          status: 'ok' as ServiceHealthStatus,
          severity: 'recovery' as AlertSeverity,
          reasons: ['Wartość wróciła poniżej progu alarmowego'],
          timestamp: sample.checkedAt,
        };
        alert = {
          id: makeId(),
          serviceId: service.id,
          serviceName: service.name,
          severity: 'recovery',
          title: formatAlertTemplate(notificationConfig.titleTemplate, vars),
          message: formatAlertTemplate(notificationConfig.bodyTemplate, vars),
          value: sample.currentValue,
          threshold: threshold.warningValue,
          baseline: sample.baselineValue,
          ratio,
          unitLabel: service.unitLabel,
          timestamp: sample.checkedAt,
          acknowledged: false,
          source: 'auto',
        };
      }
    }
  } else {
    consecutiveNormalPolls = 0;
  }

  const nextStatus: ServiceHealthStatus =
    nextActiveSeverity === 'critical'
      ? 'critical'
      : nextActiveSeverity === 'warning'
        ? 'warning'
        : 'ok';

  const statusChanged = previous.status !== nextStatus;
  const nextState: ServiceState = {
    serviceId: service.id,
    status: nextStatus,
    currentValue: sample.currentValue,
    baselineValue: sample.baselineValue,
    ratio,
    providerStatus: sample.providerStatus,
    message: sample.message,
    lastCheckedAt: sample.checkedAt,
    lastChangedAt: statusChanged ? sample.checkedAt : previous.lastChangedAt,
    lastError: null,
    indicators: sample.indicators,
    history: nextHistory,
    consecutiveNormalPolls,
    activeAlertSeverity: nextActiveSeverity,
    lastAlertSentAt,
    triggeredReasons: reasons,
  };

  const shouldNotify = shouldDispatchNotification(service, alert, notificationConfig, new Date(nowMs));

  return { nextState, alert, shouldNotify };
}

export function evaluateError(
  service: ServiceMonitor,
  prev: ServiceState | undefined,
  errorMessage: string,
  notificationConfig: NotificationConfig,
  nowMs: number = Date.now(),
): EvaluationResult {
  const previous = prev ?? createInitialServiceState(service.id);
  const checkedAt = new Date(nowMs).toISOString();
  const nextState: ServiceState = {
    ...previous,
    status: 'error',
    lastCheckedAt: checkedAt,
    lastChangedAt: previous.status !== 'error' ? checkedAt : previous.lastChangedAt,
    lastError: errorMessage,
    message: `Błąd połączenia: ${errorMessage}`,
  };

  let alert: AlertEvent | null = null;
  if (notificationConfig.notifyOnError && previous.status !== 'error') {
    alert = {
      id: makeId(),
      serviceId: service.id,
      serviceName: service.name,
      severity: 'error',
      title: `⚠️ ${service.name}: Błąd pobierania danych`,
      message: errorMessage,
      value: previous.currentValue,
      threshold: service.threshold.warningValue,
      baseline: previous.baselineValue,
      ratio: previous.ratio,
      unitLabel: service.unitLabel,
      timestamp: checkedAt,
      acknowledged: false,
      source: 'auto',
    };
  }

  const shouldNotify = shouldDispatchNotification(service, alert, notificationConfig, new Date(nowMs));
  return { nextState, alert, shouldNotify };
}

export function shouldDispatchNotification(
  service: ServiceMonitor,
  alert: AlertEvent | null,
  config: NotificationConfig,
  now: Date = new Date(),
): boolean {
  if (!alert) return false;
  if (!config.enabled) return false;
  if (service.muted) return false;
  if (config.dndActive) return false;

  if (alert.severity === 'warning' && config.minSeverity === 'critical') {
    return false;
  }

  if (isWithinQuietHours(config.quietHours, now)) {
    if (!(alert.severity === 'critical' && config.quietHours.allowCriticalOverride)) {
      return false;
    }
  }

  return true;
}
