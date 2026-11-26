# DownGuard — Desktopowy Monitor Usług & Alertów

Aplikacja desktopowa (**Electron + React + TypeScript**) uruchamiana na komputerze z systemem **Windows 64-bit** (`DownGuard.exe`), monitorująca wybrane usługi z **Downdetector Enterprise API v2**, oficjalnego **API Latarnia KSeF (MF)**, darmowych **Statuspage API v2**, kanałów **RSS/Atom**, **HTTP Ping** i **Custom JSON** — z automatycznymi aktualizacjami z **GitHub Releases**, wbudowaną sekcją **Changelog i wersja**, rozbudowanym systemem powiadomień oraz pełnym edytorem wyglądu i layoutu.

## Architektura

```text
electron/
├── main.ts                 # Proces główny: okno, zasobnik systemowy (Tray), powiadomienia Windows, IPC, auto-updater
├── preload.ts              # Bezpieczny most contextBridge (contextIsolation: true)
├── iconGenerator.ts        # Dynamiczne ikony PNG (zielony/pomarańczowy/czerwony status w Tray)
└── core/
    ├── types.ts            # Wspólne modele domeny, konfiguracji i aktualizacji
    ├── catalog.ts          # Katalog presetów (KSeF, e-Doręczenia, ePUAP, BLIK, banki PL, Statuspage), 5 motywów i 3 profile
    ├── onlineCatalog.ts    # Wyszukiwarka online (Downdetector API, automatyczne wykrywanie Statuspage, Wikidata PL, RSS)
    ├── evaluator.ts        # Silnik reguł: limity bezwzględne, mnożnik vs baseline, histereza, cooldown, cisza nocna
    ├── storage.ts          # Atomowy zapis JSON (config.json, alerts.json) + normalizacja profili
    ├── monitorEngine.ts    # Harmonogram odpytywania, zdarzenia alertów i historia incydentów
    ├── updater.ts          # Auto-updater z GitHub Releases (latest.json, SHA-256, PowerShell self-updater, parser CHANGELOG.md)
    └── providers/
        ├── downdetectorApi.ts  # Oficjalne Downdetector Enterprise API v2 (OAuth2 client_credentials + JWT)
        ├── statuspage.ts       # Oficjalne Statuspage API v2 z odfiltrowaniem węzłów POP i maintenance
        ├── rssFeed.ts          # Oficjalne kanały RSS/Atom i doniesienia o awariach
        ├── httpPing.ts         # Bezpośrednie sprawdzanie HTTP/HTTPS i opóźnienia (ms)
        ├── customJson.ts       # Endpointy JSON (w tym oficjalne API Latarnia KSeF: AVAILABLE/MAINTENANCE/FAILURE)
        └── simulator.ts        # Realistyczny symulator 24h Downdetector do testów lokalnych
src/                        # Interfejs użytkownika (React 18 + Vanilla CSS z dynamicznymi tokenami)
tests/                      # Testy jednostkowe, integracyjne HTTP, testy UI (JSDOM) i E2E (Electron)
CHANGELOG.md                # Historia zmian bundlowana w aplikacji i publikowana w GitHub Releases
```

## Automatyczne aktualizacje z GitHub Releases

1. Po uruchomieniu (oraz cyklicznie co 4h, konfigurowalne w sekcji **Changelog i wersja**) DownGuard sprawdza manifest:
   `https://github.com/michaldaszewski-oss/downguard/releases/latest/download/latest.json`
2. Gdy pojawi się nowsza wersja (`semver > current`), aplikacja pobiera `DownGuard-win32-x64.zip` w tle z paskiem postępu i **obowiązkowo weryfikuje sumę kontrolną SHA-256**.
3. Po weryfikacji aktualizacja instaluje się automatycznie po kliknięciu **„Zainstaluj i uruchom ponownie”** lub przy zamknięciu aplikacji (bez utraty usług, motywów i historii alertów zapisanych w `%APPDATA%`).

## Komendy deweloperskie, testy i publikacja

```bash
# Sprawdzenie typów, testy jednostkowe/integracyjne/UI, kompilacja i test E2E Electron
npm run test:all

# Uruchomienie lokalne
npm start

# Budowa paczki Windows 64-bit (.exe + ZIP + latest.json + SHA256SUMS.txt + sync Google Drive)
npm run package:win

# Publikacja kodu, taga vX.Y.Z i GitHub Release z wszystkimi artefaktami auto-aktualizacji
npm run publish:github
```

Pełna historia zmian znajduje się w pliku [CHANGELOG.md](./CHANGELOG.md) oraz bezpośrednio w aplikacji w zakładce **Changelog i wersja**.
