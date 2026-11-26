# Changelog — DownGuard

Wszystkie istotne zmiany w aplikacji **DownGuard** są dokumentowane w tym pliku zgodnie z zasadami [Keep a Changelog](https://keepachangelog.com/pl/1.1.0/) oraz [Semantic Versioning](https://semver.org/).

## [1.1.6] - 2026-11-26

### Zmiany
- **Formularze czujek**: zmieniono przykładowe podpowiedzi adresów stron w formularzach (`HTTPS / curl`, `Ping`, `Źródła i Kopia`) na ogólny adres `example.com`.
- **Wydanie gotowe do testu nowego aktualizatora `DownGuardUpdater.exe`** (`v1.1.5 → v1.1.6`).

## [1.1.5] - 2026-11-26

### Nowości / Naprawa auto-aktualizacji
- **Nowy, osobny natywny proces aktualizujący `DownGuardUpdater.exe` (Go win32-x64 — bez PowerShella!)**:
  - Zamiast ukrytego skryptu PowerShell, obok `DownGuard.exe` dostarczany jest samodzielny, natywny program Windows **`DownGuardUpdater.exe`** (~2,5 MB, zero zależności, zero blokad ExecutionPolicy, natywne Unicode UTF-16 Win32 API dla polskich znaków i spacji w ścieżkach).
  - **Potwierdzenie startu (handshake)**: `DownGuard.exe` kopiuje `DownGuardUpdater.exe` do `%TEMP%\downguard-updates\`, przekazuje zadanie przez UTF-8 `update-job.json` i **nie zamyka się**, dopóki osobny proces `DownGuardUpdater.exe` nie potwierdzi swojego uruchomienia.
  - **Widoczne okno postępu aktualizacji**: użytkownik widzi na żywo postęp `[1/5]`–`[5/5]` (zamykanie procesów pomocniczych Electron przez Win32 API, natywne rozpakowanie ZIP, kopiowanie z ponawianiem i atomowym `.old`, odblokowanie plików i ponowne uruchomienie `DownGuard.exe`).
  - **Wyraźna diagnostyka błędów**: w razie np. braku uprawnień do zapisu lub zablokowania pliku przez antywirus, aktualizator wyświetla natywne okno komunikatu Windows, zapisuje log `%TEMP%\downguard-updates\last-update.log` i ponownie uruchamia `DownGuard.exe`.

## [1.1.4] - 2026-11-26

### Zmiany
- **Tylko darmowe API — usunięto płatną konfigurację Downdetector Enterprise (Client ID / Client Secret)**:
  - Usunięto formularze logowania / kluczy API z zakładki ustawień (teraz **„Źródła i Kopia”**) oraz wszystkie płatne presety z katalogu (BLIK, Orange, Play, PKO BP, mBank, Allegro, InPost i Steam działają w 100% na darmowych źródłach bez konta i kluczy).
  - Wyszukiwarka online i okno dodawania czujek opierają się wyłącznie na darmowych źródłach: **Statuspage API v2**, **API Latarnia KSeF MF**, **Prosty Ping (ICMP/TCP)**, **HTTPS / curl**, **RSS/Atom** oraz **własnym JSON**.
  - Zachowano wybór domeny regionalnej (`downdetector.pl`, `.com`, itd.) dla szybkich linków podglądu w przeglądarce.

## [1.1.3] - 2026-11-26

### Nowości
- **Uproszczone dodawanie czujek (2 główne ścieżki)**:
  - **1. Gotowe z katalogu API**: szybki wybór z katalogu i wyszukiwarki online (KSeF, e-Doręczenia, ePUAP, BLIK, Cloudflare, GitHub, Downdetector API) w 2 kliknięciach.
  - **2. Prosty Ping / HTTPS (curl)**: dedykowany, przejrzysty formularz do monitorowania własnych stron WWW (próba HTTPS `GET` / `HEAD` jak `curl -I` z automatycznym dodawaniem `https://`) oraz serwerów/IP (**Ping ICMP** i **TCP Ping** na wybrany port).
  - Sekcja **Zaawansowane (RSS / JSON)** pozostaje dostępna w osobnej zakładce.

### Poprawki
- **Naprawa fałszywych ostrzeżeń dla czujek HTTPS / Ping (np. `example.com` przy ~200 ms i progu 2000 ms)**:
  - Zmiana typu czujki na `HTTPS / curl` lub `Ping` automatycznie ustawia właściwe progi w milisekundach i tryb bezwzględny (`absolute`) zamiast pozostawiać domyślne wartości `1` / `3` i tryb mnożnika z szablonu Statuspage.
  - Usunięto sztuczną bazę `150 ms` w `HttpPingProvider`, która mogła wyzwalać fałszywe alarmy mnożnikowe.
  - Automatyczna naprawa wcześniej zapisanych czujek HTTP/Ping w `config.json`, które odziedziczyły błędny próg `1 ms` lub `3 ms`.
  - Na kartach usług w stanie Ostrzeżenie/Krytyczny wyświetlany jest teraz dokładny **powód** wywołania alarmu.

## [1.1.2] - 2026-11-26

### Poprawki
- **Naprawa automatycznej aktualizacji na Windows 11**:
  - Zapis skryptu `apply-update.ps1` w kodowaniu **UTF-8 z BOM**, dzięki czemu Windows PowerShell 5.1 poprawnie obsługuje polskie znaki w nazwach katalogów użytkownika (np. `C:\Users\Michał\...`).
  - Oczekiwanie na zakończenie nie tylko procesu głównego, ale także **wszystkich procesów pomocniczych Electron (`DownGuard.exe`)** przed podmianą plików, eliminując blokady plików przy nadpisywaniu.
  - Szybkie rozpakowywanie archiwum przez `[System.IO.Compression.ZipFile]` (z zapasowym `Expand-Archive`), bezpieczne kopiowanie przez `robocopy.exe` z ponawianiem (`/R:12 /W:1`) oraz automatyczne odblokowywanie plików `Unblock-File`.
  - Gwarantowane ponowne uruchomienie aplikacji także w razie błędu oraz zapis diagnostycznego logu `%TEMP%\downguard-updates\last-update.log` z prezentacją ewentualnego błędu w UI.
- **Opóźniony i rozłożony w czasie start monitoringu czujek**:
  - Po uruchomieniu aplikacji zapisane czujki nie testują już połączeń natychmiast ani wszystkie naraz — startują z **5-sekundowym opóźnieniem** i są odseparowane od siebie o **minimum 1,5 sekundy** (≥ 1 s), a ich cykliczne odpytywanie zachowuje ten odstęp.
  - Ręczne odświeżenie wszystkich usług („Sprawdź”) również uruchamia czujki sekwencyjnie z odstępem co najmniej 1,5 s między kolejnymi testami.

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
