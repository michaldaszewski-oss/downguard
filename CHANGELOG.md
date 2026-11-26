# Changelog — DownGuard

Wszystkie istotne zmiany w aplikacji **DownGuard** są dokumentowane w tym pliku zgodnie z zasadami [Keep a Changelog](https://keepachangelog.com/pl/1.1.0/) oraz [Semantic Versioning](https://semver.org/).

## [1.1.1] - 2026-11-26

### Test aktualizacji
- **Test automatycznej aktualizacji (GitHub Releases)**: wydanie testowe potwierdzające poprawne wykrywanie nowej wersji przez manifest `latest.json`, weryfikację sumy kontrolnej **SHA-256** oraz aktualizację aplikacji.
- **Stopka aplikacji**: dodano na dole ekranu informację o producencie oprogramowania **„made by Misiek”** (widoczną w dolnym pasku statusu oraz w sekcji „Changelog i wersja”).

## [1.1.0] - 2026-11-26

### Nowości
- **Automatyczne aktualizacje z GitHub Releases**: sprawdzanie nowych wersji przy starcie i cyklicznie w tle, pobieranie archiwum `DownGuard-win32-x64.zip` z paskiem postępu, obowiązkowa weryfikacja sumy kontrolnej **SHA-256** oraz automatyczna instalacja i restart bez utraty ustawień użytkownika.
- **Sekcja „Changelog i wersja” w aplikacji**: podgląd bieżącej wersji, statusu i konfiguracji auto-aktualizacji, lokalna historia zmian (`CHANGELOG.md`) oraz lista wydań na żywo z GitHub Releases.
- **Wyszukiwarka usług online**: automatyczne wyszukiwanie na żywo w oficjalnym Downdetector Enterprise API v2, katalogu firm/domen z automatycznym wykrywaniem darmowych Statuspage API v2, Wikidata PL oraz generator monitorów RSS awarii 1-kliknięciem.
- **Polska e-administracja i płatności**: dodano oficjalne, darmowe **API Latarnia KSeF (Ministerstwo Finansów)** (`api-latarnia.ksef.mf.gov.pl/status` + komunikaty MF), **e-Doręczenia**, **ePUAP**, **BLIK**, **Profil Zaufany**, **PUE ZUS**, **e-Urząd Skarbowy**, **CEIDG**, **IKP**, **mObywatel** oraz główne polskie banki i telekomy.
- **Rozszerzone Statuspage v2**: dodano zweryfikowane presety dla Dropbox, Shopify, Epic Games / Fortnite, Twilio, Linear i npm.

### Poprawki
- **Cloudflare Statuspage v2**: odfiltrowano globalne węzły brzegowe POP (kody lotniskowe IATA) oraz planowe prace serwisowe (`under_maintenance`), eliminując fałszywe alarmy krytyczne (np. 32 incydenty zamiast 1 faktycznego incydentu minor).
- **Wyszukiwanie w katalogu**: obsługa zapytań bez polskich znaków diakrytycznych (`edoreczenia`, `epuap`, `blik`, `ksef`) oraz filtrowanie po kategoriach.
- **Kontrast motywów**: automatyczne wyliczanie koloru tekstu przycisków akcentu (`--accent-fg`) na podstawie luminancji WCAG dla motywów jasnych i ciemnych.

### Infrastruktura
- **Publikacja GitHub Releases + manifest `latest.json` + `SHA256SUMS.txt`** oraz workflow GitHub Actions (`.github/workflows/ci.yml` i `release.yml`).
- **Automatyczna synchronizacja z Google Drive** po każdej kompilacji Windows 64-bit.

## [1.0.0] - 2026-11-26

### Pierwsze wydanie
- Desktopowa aplikacja Electron + React + TypeScript dla Windows 64-bit (`DownGuard.exe`).
- Architektura wieloźródłowa: Downdetector Enterprise API v2 (OAuth 2.0), Statuspage API v2, RSS/Atom, HTTP Ping, Custom JSON oraz Symulator 24h Downdetector.
- Silnik reguł alertowych: progi ostrzegawcze i krytyczne, mnożnik względem bazy (`baseline`), histereza wygaszania, cooldown z natychmiastową eskalacją, powiadomienia `recovery`, cisza nocna i tryb DND.
- System powiadomień: Windows Toast, banery w aplikacji, 5 sygnałów Web Audio API + własny plik WAV/MP3/OGG, edytor szablonów komunikatów, ikona w zasobniku (Tray) z dynamicznym kolorem statusu.
- Studio Wyglądu i Layoutu: siatka drag-and-drop ze zmianą rozmiaru kart (`1/4`–`100%`), 4 tryby widoku (`Siatka`, `Lista`, `Kompakt`, `NOC`), 5 motywów, 12 kolorów, typografia, gęstość, własny CSS oraz profile JSON.
