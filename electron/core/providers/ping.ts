import { execFile } from 'node:child_process';
import net from 'node:net';
import { ProviderSample, ServiceMonitor } from '../types';
import { ProviderContext, ServiceProvider } from './base';

const SAFE_HOST_REGEX = /^[a-zA-Z0-9.-]+$/;

export function extractPingTarget(raw: string): { host: string; port?: number } {
  const trimmed = raw.trim();
  if (!trimmed) return { host: '' };

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      return {
        host: u.hostname,
        port: u.port ? Number.parseInt(u.port, 10) || undefined : undefined,
      };
    } catch {
      // fall through to manual cleanup
    }
  }

  const stripped = trimmed.replace(/^[^/]*:\/\//, '').split('/')[0].trim();
  const colonIdx = stripped.lastIndexOf(':');
  if (colonIdx > 0 && stripped.indexOf(':') === colonIdx) {
    const maybePort = Number.parseInt(stripped.slice(colonIdx + 1), 10);
    if (!Number.isNaN(maybePort) && maybePort > 0 && maybePort <= 65535) {
      return { host: stripped.slice(0, colonIdx), port: maybePort };
    }
  }
  return { host: stripped };
}

export function parsePingLatencyMs(output: string): number | null {
  // Matches English ("time=23ms", "time<1ms", "time=23.4 ms") and Polish Windows ("czas=23 ms", "czas<1 ms")
  const direct = output.match(/(?:time|czas|zeit|temps)\s*([=<])\s*([0-9]+(?:[.,][0-9]+)?)\s*ms/i);
  if (direct) {
    const num = Number.parseFloat(direct[2].replace(',', '.'));
    if (Number.isFinite(num)) {
      return Math.max(1, Math.round(num));
    }
  }

  // Fallback to summary line ("Average = 23ms" / "Średni = 23 ms")
  const avg = output.match(/(?:Average|Średni|Mittelwert)\s*=\s*([0-9]+(?:[.,][0-9]+)?)\s*ms/i);
  if (avg) {
    const num = Number.parseFloat(avg[1].replace(',', '.'));
    if (Number.isFinite(num)) {
      return Math.max(1, Math.round(num));
    }
  }
  return null;
}

function runTcpPing(host: string, port: number, timeoutMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(Math.max(1, Math.round(performance.now() - start)));
    };

    socket.setTimeout(timeoutMs, () => {
      finish(new Error(`Przekroczono czas połączenia TCP ${host}:${port} (${timeoutMs} ms)`));
    });
    socket.once('connect', () => finish());
    socket.once('error', (err) => {
      finish(new Error(`Błąd połączenia TCP ${host}:${port}: ${err.message}`));
    });
  });
}

function runIcmpPing(host: string, timeoutMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    const args = isWin
      ? ['-n', '1', '-w', String(Math.max(1000, timeoutMs)), host]
      : ['-c', '1', '-W', String(Math.max(1, Math.ceil(timeoutMs / 1000))), host];

    const start = performance.now();
    execFile('ping', args, { timeout: timeoutMs + 2500, windowsHide: true }, (err, stdout, stderr) => {
      const combined = `${stdout || ''}\n${stderr || ''}`;
      if (err) {
        reject(new Error(`Host ${host} nie odpowiada na ping ICMP`));
        return;
      }
      const parsed = parsePingLatencyMs(combined);
      const fallbackMs = Math.max(1, Math.round(performance.now() - start));
      resolve(parsed ?? fallbackMs);
    });
  });
}

export class PingProvider implements ServiceProvider {
  async fetchSample(service: ServiceMonitor, _ctx: ProviderContext): Promise<ProviderSample> {
    const rawTarget = service.providerConfig.pingHost || service.providerConfig.targetUrl || '';
    const { host, port: portFromInput } = extractPingTarget(rawTarget);
    if (!host) {
      throw new Error('Brak adresu hosta lub IP dla monitora Ping.');
    }
    if (!SAFE_HOST_REGEX.test(host) && !net.isIP(host)) {
      throw new Error(`Nieprawidłowa nazwa hosta lub adresu IP: "${host}".`);
    }

    const timeoutMs = Math.max(1000, service.providerConfig.timeoutMs ?? 5000);
    const useTcp = service.providerConfig.pingMethod === 'tcp' || Boolean(portFromInput);
    const tcpPort = portFromInput ?? service.providerConfig.pingPort ?? 443;

    const elapsedMs = useTcp
      ? await runTcpPing(host, tcpPort, timeoutMs)
      : await runIcmpPing(host, timeoutMs);

    const modeLabel = useTcp ? `TCP :${tcpPort}` : 'ICMP';

    return {
      currentValue: elapsedMs,
      baselineValue: 0,
      providerStatus: 'none',
      message: `Ping ${modeLabel} OK (${host}) — ${elapsedMs} ms`,
      indicators: [{ name: `${modeLabel} ${elapsedMs} ms`, status: 'operational' }],
      checkedAt: new Date().toISOString(),
    };
  }
}
