# Sędziowanie – mecze i rozliczenia (PWA)

Aplikacja webowa PWA do ewidencji sędziowanych meczów, weryfikacji przelewów na koniec miesiąca
oraz podsumowań miesięcy, rund i sezonów. Przeznaczona **wyłącznie dla Windows** (Edge/Chrome)
i **Androida** (Chrome/Edge/Samsung Internet). Działa offline, bez backendu: dane są w IndexedDB
przeglądarki (z awaryjnym `localStorage`).

Adres po wdrożeniu: **https://p4pryq.github.io/sedziowanie-mecze/**

![Lista meczów – Windows](screenshots/desktop-matches.png)

## Funkcje

| Obszar | Co robi |
|---|---|
| **Mecze** | Dodawanie / edycja / usuwanie (z cofnięciem). Data z automatycznym dniem tygodnia, godzina, drużyny, rozgrywki, ranga, rola (`Główny`, `Asystent`, `Główny (2)`), km, zarobek netto, płatność (`Przelew` / `Gotówka` / `Nieokreślone`), status przelewu (`Oczekuje` / `Zgodny` / `Niezgodny`), notatki. Podpowiedzi z historii i autouzupełnianie stawki wg ostatniego meczu w tych samych rozgrywkach i roli. Filtry, wyszukiwanie, sortowanie, operacje grupowe. |
| **Rozliczenia** | Dla każdego miesiąca: sumy **Przelew / Gotówka / Łącznie**, liczba meczów, pole „faktycznie otrzymany przelew” z automatyczną różnicą `otrzymany − wyliczony`, lista meczów przelewowych do odhaczania przy sprawdzaniu wyciągu (odhaczenie ustawia status `Zgodny`), szybkie przypisanie płatności meczom „nieokreślonym”, tabela wszystkich miesięcy ze statusem. |
| **Podsumowania** | Grupowanie po miesiącach, rundach (jesień/wiosna) i sezonach (`2024/2025`…). Granice sezonu i rundy wiosennej ustawisz w Ustawieniach. Metryki: liczba meczów, rozbicie na role, suma i średnia km, suma netto, średnia stawka za mecz i za km, przelew/gotówka. Wykres zarobku w miesiącach. |
| **Import** | `.xlsx` / `.xls` / `.csv` (średnik, przecinek, tabulator; UTF-8 lub CP1250). Automatyczne wykrycie wiersza nagłówka i mapowania kolumn (również kolumny płatności **bez nagłówka**), podgląd z możliwością zmiany mapowania, odfiltrowanie wierszy podsumowujących (`24/25`, `2024/2025`, „Suma”, wiersze bez daty lub bez drużyn i roli), pomijanie duplikatów, porównanie sum z arkuszem **Podsumowanie**. |
| **Eksport** | Kopia zapasowa `.json` (pełne przywrócenie), `.csv` dla polskiego Excela, `.xlsx` z arkuszami *Mecze* (z formą płatności i statusem), *Podsumowanie* (sezony) i *Rozliczenia* (miesiące). |
| **Raport PDF** | Raport miesiąca / rundy / sezonu / zakresu dat do druku lub zapisu jako PDF (okno drukowania przeglądarki). |
| **PWA** | Manifest ze `shortcuts`, `screenshots` (wide + narrow), `display_override` (Window Controls Overlay na Windows), ikony maskable, `file_handlers` (otwieranie .xlsx/.csv z Eksploratora), service worker offline-first ze ścieżkami względnymi, przycisk „Zainstaluj” oparty na `beforeinstallprompt`, powiadomienie o nowej wersji. |

### Formularz meczu

* **Ranga meczu** – lista: Seniorzy, A1, A2, B1, B2, C1, C2, D1, D2, E1, E2.
* **Rozgrywki / Liga** – lista zależna od rangi: dla *Seniorzy* V liga, Klasa Okręgowa, A Klasa, B Klasa, Sparing; dla pozostałych rang I–VI liga i Sparing. Starsze wpisy spoza list (Turniej, Puchar Polski, CLJ, roczniki 2017/2019, U16) są zachowane i widoczne w formularzu jako „(spoza listy)”.
* **Gospodarz / Gość** – osobne pola z podpowiedziami nazw drużyn z historii.
* **Podpowiedź płatności** – jeśli gospodarz był już gospodarzem w sędziowanym meczu, forma płatności ustawia się jak w ostatnim takim meczu z określoną płatnością (Przelew/Gotówka); obok widać, z którego meczu pochodzi. Nazwy są dopasowywane z tolerancją skrótów („Zagłebie Sos.” = „Zagłębie Sosnowiec”, „KS Unia DG.” = „Unia D.G.”), ale drużyny rezerw („CKS II” ≠ „CKS III”) są rozróżniane.
* **Podpowiedź stawki** – ostatnia stawka dla tej samej rangi i roli (najlepiej też rozgrywek); aktualizuje się przy zmianie rangi/roli, dopóki nie wpiszesz kwoty ręcznie.

### Mecze z arkusza Excel w aplikacji

Wszystkie mecze z `Sedziowane_mecze.xlsx` są dołączone jako `data/mecze.json` i wczytują się automatycznie przy pierwszym uruchomieniu na każdym urządzeniu (każdy mecz tylko raz – usunięty lub zmieniony nie wraca). Po aktualizacji arkusza wygeneruj plik ponownie:

```bash
node tools/excel-to-seed.mjs "C:\Users\ASUS\OneDrive\Documents\Sedziowane_mecze.xlsx"
```

Skrypt wypisze pominięte wiersze (sumy „24/25”, „RUNDA WIOSENNA:”), wartości spoza list i kontrolę z arkuszem *Podsumowanie*. Nowe mecze z pliku pojawią się po wdrożeniu; ręcznie: **Dane → Dodaj brakujące mecze z arkusza**.

> ⚠️ Repozytorium i GitHub Pages są publiczne (o ile nie masz płatnego planu z prywatnymi Pages) – `data/mecze.json` z drużynami i kwotami będzie dostępny pod adresem strony. Jeśli tego nie chcesz, usuń plik z repozytorium i importuj arkusz ręcznie w zakładce **Dane** na każdym urządzeniu.

### Synchronizacja między urządzeniami (GitHub Gist)

Każde urządzenie trzyma pełną kopię danych i działa offline. Po połączeniu z GitHubem dane są dodatkowo zapisywane w **sekretnym gist-cie** na Twoim koncie i scalane między urządzeniami:

1. **Ustawienia → Synchronizacja → „Utwórz token na GitHubie”**: otworzy się formularz z zaznaczonym uprawnieniem `gist`. Ustaw ważność tokenu i kliknij *Generate token*.
2. Skopiuj token (`ghp_…`), wklej go w aplikacji (na telefonie przycisk **Wklej**) i kliknij **Połącz i synchronizuj**. Przy pierwszym połączeniu aplikacja utworzy gist `sedziowanie-mecze.json`.
3. Na drugim urządzeniu wklej ten sam token (albo nowy z tego samego konta). Aplikacja znajdzie istniejący gist i scali dane.

Jak to działa:
* zmiany wysyłają się kilka sekund po zapisie, a pobierają przy otwarciu aplikacji, po powrocie online, po powrocie do aplikacji i co 5 minut; ręcznie służy do tego ikona chmurki w nagłówku (zielona kropka: zsynchronizowano, pomarańczowa: offline, czerwona: błąd);
* przy konflikcie wygrywa nowsza zmiana danego meczu lub miesiąca; mecz usunięty na jednym urządzeniu znika na pozostałych i nie wraca z dołączonego arkusza;
* token jest zapisany tylko w tej przeglądarce i nie trafia do kopii `.json`; **Rozłącz to urządzenie** usuwa go z urządzenia.

> Sekretny gist nie jest wyszukiwalny ani widoczny na profilu, ale każdy, kto zna jego adres, może go odczytać. Token pozwala tylko na dostęp do gistów; jeśli zgubisz telefon, unieważnij go na github.com → Settings → Developer settings → Personal access tokens.

### Drużyny i boiska (mapa)

Zakładka **Drużyny** (`#/druzyny`, klawisz `4`) zestawia mecze z listą drużyn seniorskich z 11 tabel 90minut.pl (IV liga, V liga, klasy okręgowe, A i B klasa Śląskiego ZPN).

* **Tylko seniorzy.** Do statystyk wchodzą mecze z rangą *Seniorzy* (przełącznik „Licz mecze młodzieżowe”) i drużyny seniorskie. Rezerwy (`II`, `III`) mają `isSenior: false` i są ukryte, przełącznik to „Rezerwy i nieseniorskie”.
* **Odwiedzone boisko = gospodarz.** Boisko liczy się tylko wtedy, gdy drużyna była gospodarzem, czyli pierwszą nazwą przed `vs` / `-` / `–` w kolumnie *Drużyny*. Dotyczy to meczów ligowych i sparingów.
* **KPI:** procent i liczba drużyn, którym sędziowałeś (np. `41 / 152`), procent i liczba boisk, na których byłeś, liczba meczów w statystyce, liczba nazw bez dopasowania.
* **Dopasowanie nazw** (`js/teamMatch.js`): ignoruje wielkość liter i polskie znaki, rozwija skróty (`Sos.` → Sosnowiec, `D.G.`/`DG` → Dąbrowa Górnicza, `M.` → Małe, `B-B` → Bielsko-Biała), pomija prefiksy klubów (KS, LKS, UKS…), rok założenia (`AKS 1917`) i dopisaną rangę (`A1`), toleruje literówkę i spację (`Java Fit` = `JavaFit`). Szuka też w miejscowości z nawiasu: `Zew Sosnowiec` → *Zew Kazimierz (Sosnowiec)*. Rezerwy pasują tylko do rezerw. Niejednoznaczne nazwy nie są przypisywane automatycznie.
* **Aliasy:** sekcja *Nazwy z meczów bez dopasowania* pozwala przypisać nazwę z arkusza do drużyny („Przypisz…”), dodać ją jako nową drużynę albo pominąć (np. drużyny spoza listy). Aliasy można też dodawać i usuwać w szczegółach drużyny.
* **Edycja listy:** dodawanie, edycja (nazwa, miejscowość, liga, `lat`/`lng`, status seniorski), usuwanie i „Przywróć z 90minut”. Zmiany są zapisywane jako nakładka na `data/senior_teams.json` (localStorage), trafiają do kopii zapasowej, eksportu/importu JSON i do synchronizacji przez Gist (scalane wpis po wpisie).
* **Mapa** (Leaflet + kafelki OpenStreetMap) ma dwie warstwy: wszystkie drużyny (szare kropki, z niebieską obwódką sędziowane tylko na wyjeździe) i boiska, na których byłeś (duże niebieskie). Kliknięcie pinezki pokazuje mecze u tego gospodarza oraz sumę km i zarobku. Drużyny bez współrzędnych są w panelu bocznym (na telefonie wysuwany arkusz u dołu): „Ustaw” → kliknij miejsce na mapie.
* **Offline:** Leaflet, lista drużyn, pinezki i lista działają z cache. Kafelki podkładu wymagają internetu (wcześniej oglądane mogą być w pamięci przeglądarki), wtedy mapa pokazuje komunikat.
* **Położenie pinezek** to środek miejscowości lub dzielnicy z OpenStreetMap (Nominatim), nie dokładne boisko. Popraw je w szczegółach drużyny: „Wybierz na mapie” albo wpisz współrzędne.

#### Odświeżenie listy drużyn z 90minut.pl

```bash
node tools/fetch-90minut.mjs                  # albo: npm run teams
node tools/fetch-90minut.mjs --no-geocode     # bez geokodowania (zostawia stare współrzędne)
node tools/fetch-90minut.mjs --retry-missing  # ponów zapytania, które wcześniej nic nie zwróciły
```

* Skrypt działa lokalnie w Node 22 na Windowsie, nie w przeglądarce. Dekoduje ISO-8859-2 (wg `Content-Type`), wysyła nagłówek `User-Agent`, robi 2 s przerwy między stronami 90minut i 1,1 s między zapytaniami do Nominatim. Ponawia próbę przy błędach.
* Wynik trafia do `data/senior_teams.json`: nazwa, miejscowość, liga, źródło, `isSenior`/`isReserve`, `lat`/`lng`, raport `sources`. Geokodowanie jest zapamiętywane w `tools/cache/geocode.json`, więc kolejne uruchomienia nie odpytują API.
* Nazwy wsi się powtarzają (Psary, Sarnów…), dlatego wybierany jest kandydat z województwa śląskiego najbliższy środkowi danej ligi.
* Jeśli strona zwróci błąd albo blokadę, skrypt wypisze raport i zakończy się kodem 2, ale nie przerwie pracy. Drużyny z tej ligi zostają z poprzedniego pliku (`stale: true`).
* Ręczne uzupełnienia (drużyny spoza tabel, poprawki współrzędnych) wpisz w `tools/90minut-manual.json`. Lista adresów jest w `SOURCES` na początku skryptu.

### Windows i Android

* **Windows:** boczna nawigacja, gęste tabele z sortowaniem, zaznaczaniem i nawigacją klawiaturą, tytuł w pasku okna (WCO).
* **Android:** dolna nawigacja, przycisk „+” (FAB), karty meczów pogrupowane po miesiącach, wyszukiwarka z panelem **Filtry** (licznik aktywnych filtrów), statystyki w przewijanym pasku, karty zamiast tabel w Podsumowaniach i Rozliczeniach, weryfikacja przelewu na górze Rozliczeń (przyciski Przelew/Gotówka pod meczem), zakładka Drużyny podzielona na **Mapa / Lista / Nazwy** z opcjami w zwijanym panelu, dialog drużyny z historią meczów na górze, pełnoekranowe formularze zamykane przyciskiem Wstecz (dzień tygodnia pod datą, „Zapisz i kolejny”), brak opóźnienia dotyku, pola min. 44 px, bezpieczne marginesy (`safe-area-inset`).

### Skróty klawiszowe

| Klawisz | Akcja |
|---|---|
| `N` | nowy mecz |
| `1`–`6` | Mecze / Rozliczenia / Podsumowania / Drużyny / Dane / Ustawienia |
| `/` | szukaj |
| `↑` `↓` (`J` `K`), `Enter` | poruszanie po tabeli, edycja |
| `Spacja`, `Ctrl+A`, `Del`, `Esc` | zaznacz, zaznacz wszystkie, usuń, odznacz |
| `Ctrl+Enter` / `Ctrl+S` | zapisz formularz |
| `Shift+Ctrl+Enter` | zapisz i dodaj kolejny |
| `←` `→`, `P` | rozliczenia: poprzedni/następny miesiąc, raport PDF |
| `M` `R` `S` | podsumowania: miesiące / rundy / sezony |
| `T` | motyw jasny/ciemny |

## Struktura katalogów

```
sedziowanie-mecze/
├── index.html                 # powłoka aplikacji
├── manifest.json              # manifest PWA (shortcuts, screenshots, display_override, file_handlers)
├── service-worker.js          # cache offline, ścieżki względne do zakresu (/<repo>/)
├── .nojekyll                  # GitHub Pages bez Jekylla
├── css/app.css                # motyw jasny/ciemny, układ desktop/mobile, style druku
├── js/
│   ├── app.js                 # router (#/…), skróty klawiszowe, start
│   ├── store.js               # stan + zapis (write-through) do IndexedDB
│   ├── db.js                  # IndexedDB z awaryjnym localStorage
│   ├── model.js               # normalizacja, daty, sezony/rundy, statystyki, formatowanie
│   ├── importer.js            # parser .xlsx/.csv, mapowanie kolumn, filtr wierszy sum
│   ├── exporter.js            # JSON / CSV / XLSX
│   ├── report.js              # raport do druku / PDF
│   ├── pwa.js                 # rejestracja SW, aktualizacje, instalacja
│   ├── ui.js                  # szablony HTML z escapowaniem, dialogi, toasty
│   ├── demo.js                # dane demonstracyjne (?demo)
│   ├── teams.js               # lista drużyn + nakładka użytkownika, statystyki sędziowane/odwiedzone
│   ├── teamMatch.js           # dopasowanie nazw z arkusza do drużyn (skróty, aliasy)
│   └── views/                 # matches, matchForm, settlements, summaries, teams (mapa), data, settings
├── vendor/xlsx.core.min.js    # SheetJS CE 0.20.3 (Apache-2.0), lokalnie – działa offline
├── vendor/leaflet/            # Leaflet 1.9.4 (BSD-2-Clause) – mapa, lokalnie
├── icons/                     # ikony any + maskable + skróty
├── screenshots/               # zrzuty do okna instalacji (desktop + mobile)
├── android/                   # konfiguracja TWA (Bubblewrap) → APK/AAB
├── data/mecze.json            # mecze z arkusza Excel (dane startowe)
├── data/senior_teams.json     # drużyny seniorskie z 90minut.pl (+ współrzędne)
├── tests/                     # import / teams (Node), e2e + sync (Chrome headless)
├── tools/                     # fetch-90minut.mjs, generator ikon/zrzutów, weryfikacja PWA, helper CDP
│   ├── 90minut-manual.json    # ręczne uzupełnienia listy drużyn
│   └── cache/geocode.json     # cache geokodowania (nie jest publikowany)
└── .github/workflows/deploy.yml
```

Bez buildera: czysty HTML/CSS/JS (moduły ES). To, co jest w repozytorium, jest dokładnie tym, co działa w przeglądarce.

## Uruchomienie lokalne

Service worker i moduły ES wymagają serwera HTTP (nie `file://`):

```bash
npx http-server . -p 8080 -c-1      # albo: python -m http.server 8080
```

Otwórz `http://localhost:8080/`. Podgląd z przykładowymi danymi (bez zapisu): `http://localhost:8080/?demo`.

## Wdrożenie na GitHub Pages (GitHub Actions)

1. Wypchnij repozytorium na GitHub (`main`).
2. W repozytorium: **Settings → Pages → Build and deployment → Source: „GitHub Actions”**.
3. Każdy push do `main` uruchamia `.github/workflows/deploy.yml`:
   * `test`: weryfikacja PWA (`tools/verify-pwa.mjs`), testy parsera (`tests/import.test.mjs`), testy drużyn (`tests/teams.test.mjs`), E2E (`tests/e2e.test.mjs`) i synchronizacji (`tests/sync.test.mjs`) w Chrome headless;
   * `deploy`: kopiuje tylko pliki aplikacji do `_site/`, ustawia wersję cache service workera na skrót commita (klienci dostają komunikat „Dostępna jest nowa wersja”) i publikuje przez `actions/deploy-pages`.
4. Lista drużyn jest statycznym plikiem w repozytorium: odśwież ją lokalnie (`npm run teams`), sprawdź raport i wypchnij `data/senior_teams.json`. GitHub Actions nie pobiera danych z 90minut.pl.
5. Adres: `https://<użytkownik>.github.io/<nazwa-repo>/`. Wszystkie ścieżki (manifest, SW, ikony) są względne, więc zmiana nazwy repozytorium nic nie psuje.

Lokalnie przed pushem: `npm test` (wymaga Node 22+ oraz Chrome lub Edge).

## Instalacja aplikacji

* **Windows – Edge:** przycisk **Zainstaluj** w nagłówku aplikacji albo menu `⋯ → Aplikacje → Zainstaluj tę witrynę jako aplikację`. Aplikacja trafia do menu Start, można ją przypiąć do paska zadań; skróty (Dodaj mecz, Rozliczenia, Podsumowania, Mapa boisk) są pod prawym przyciskiem ikony. Zainstalowana aplikacja może otwierać pliki `.xlsx` i `.csv` („Otwórz za pomocą”).
* **Windows – Chrome:** przycisk **Zainstaluj** albo ikona instalacji w pasku adresu.
* **Android – Chrome / Edge / Samsung Internet:** przycisk **Zainstaluj** (okno instalacji ze zrzutami ekranu) albo menu przeglądarki → „Zainstaluj aplikację” / „Dodaj stronę do → Ekran startowy”. Przytrzymanie ikony pokazuje skróty.

Dane są przechowywane osobno w każdej przeglądarce i na każdym urządzeniu. Do przeniesienia danych między komputerem a telefonem użyj **Dane → Kopia zapasowa (.json)**, a na drugim urządzeniu wczytaj plik w tym samym miejscu. W Ustawieniach możesz poprosić przeglądarkę o trwałą pamięć (`navigator.storage.persist()`).

## Import arkusza `Sedziowane_mecze1.xlsx`

1. **Dane → Wybierz plik** (albo przeciągnij plik).
2. Domyślnie wybierany jest arkusz `Mecze`; nagłówek i kolumny są wykrywane automatycznie. Kolumnę płatności bez nagłówka parser rozpoznaje po wartościach (`Przelew`, `Gotówka`, `P`, `G`).
3. W podglądzie wiersze podsumowań (`24/25` itp.) są oznaczone jako **pominięte**, z podaną przyczyną. Wartości z arkusza `Podsumowanie` (liczba meczów, suma km, suma netto, przelew, role) są porównywane z wynikiem importu.
4. Wybierz tryb **Dodaj (pomiń duplikaty)** albo **Zastąp wszystkie mecze** i kliknij **Importuj**.

Mecze z pustą płatnością trafiają do „Nieokreślone”. Możesz to zmienić polem „Płatność, gdy pusta” albo później w Rozliczeniach. Mecze z płatnością `Przelew` dostają status `Oczekuje`.

## Opcjonalnie: APK na Androida (TWA przez Bubblewrap)

Trusted Web Activity pakuje wdrożoną PWA w aplikację Android (APK/AAB), bez osobnego kodu. Konfiguracja jest w `android/twa-manifest.json`.

```bash
npm i -g @bubblewrap/cli
cd android
bubblewrap init --manifest https://p4pryq.github.io/sedziowanie-mecze/manifest.json   # albo użyj gotowego twa-manifest.json
bubblewrap build          # → app-release-signed.apk + app-release-bundle.aab
bubblewrap fingerprint list
```

Przy pierwszym uruchomieniu Bubblewrap pobierze JDK i Android SDK oraz utworzy klucz `android.keystore`. **Nie commituj go** (jest w `.gitignore`) i zrób jego kopię, bo bez niego nie wydasz aktualizacji.

**Digital Asset Links:** bez weryfikacji domeny TWA działa, ale z paskiem adresu u góry (tryb Custom Tab). Żeby go ukryć, plik `assetlinks.json` (szablon: `android/assetlinks.template.json`, wstaw odcisk SHA-256 z `bubblewrap fingerprint list` lub z Play Console) musi być dostępny pod adresem
`https://<domena>/.well-known/assetlinks.json`, czyli w **katalogu głównym domeny**. Strona projektu (`p4pryq.github.io/sedziowanie-mecze/`) nie ma do niego dostępu, więc:

* utwórz repozytorium `p4pryq.github.io` (strona użytkownika) z plikiem `.well-known/assetlinks.json`, **albo**
* podepnij własną domenę do tego repozytorium i umieść plik w `.well-known/assetlinks.json` w tym repo (workflow go skopiuje).

Instalacja APK poza Sklepem Play: przenieś `app-release-signed.apk` na telefon i zezwól na instalację z nieznanych źródeł. Alternatywą bez Bubblewrapa jest PWABuilder (pwabuilder.com → Android), który generuje ten sam typ pakietu TWA.

## Narzędzia deweloperskie

| Polecenie | Opis |
|---|---|
| `npm test` | weryfikacja PWA + testy parsera i scalania + E2E + test synchronizacji na 3 „urządzeniach” (Chrome/Edge headless, atrapa API GitHuba) |
| `node tools/build-assets.mjs` | generuje ikony PNG z SVG i zrzuty ekranu do manifestu (dane demo) |
| `node tools/build-assets.mjs --icons` | tylko ikony |
| `node tools/excel-to-seed.mjs <plik.xlsx>` | generuje `data/mecze.json` z arkusza Excel |
| `node tools/fetch-90minut.mjs` (`npm run teams`) | pobiera drużyny z 90minut.pl i geokoduje → `data/senior_teams.json` |
| `node tools/verify-pwa.mjs` | sprawdza, czy pliki z manifestu i cache SW istnieją i mają zadeklarowane wymiary |

Dodajesz nowy plik JS? Dopisz go do `ASSETS` w `service-worker.js`. Bez tego aplikacja nie zadziała offline, a `verify-pwa` to wychwyci.

## Licencje

Kod aplikacji: do Twojej dyspozycji. SheetJS Community Edition: Apache-2.0 (`vendor/xlsx.LICENSE`). Leaflet: BSD-2-Clause (`vendor/leaflet/LICENSE`). Dane mapy i geokodowania: © współtwórcy OpenStreetMap (ODbL). Listy drużyn: 90minut.pl.
