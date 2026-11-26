import { ProviderType } from '../types';
import { ServiceProvider } from './base';
import { CustomJsonProvider } from './customJson';
import { DowndetectorApiProvider } from './downdetectorApi';
import { HttpPingProvider } from './httpPing';
import { PingProvider } from './ping';
import { RssFeedProvider } from './rssFeed';
import { SimulatorProvider } from './simulator';
import { StatuspageProvider } from './statuspage';

export class ProviderRegistry {
  readonly downdetectorApi = new DowndetectorApiProvider();
  readonly statuspage = new StatuspageProvider();
  readonly rss = new RssFeedProvider();
  readonly http = new HttpPingProvider();
  readonly ping = new PingProvider();
  readonly customJson = new CustomJsonProvider();
  readonly simulator = new SimulatorProvider();

  get(type: ProviderType): ServiceProvider {
    switch (type) {
      case 'downdetector-api':
        return this.downdetectorApi;
      case 'statuspage':
        return this.statuspage;
      case 'rss':
        return this.rss;
      case 'http':
        return this.http;
      case 'ping':
        return this.ping;
      case 'custom-json':
        return this.customJson;
      case 'simulator':
        return this.simulator;
    }
  }
}
