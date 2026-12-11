# Animowane tło dla Home Assistant

Animowane tło wideo dla dashboardów Lovelace, z dwiema poprawkami istotnymi na
tabletach:

- **Brak wielkiego znaku PLAY na Androidzie.** Wideo tła nie jest już widocznym
  elementem `<video>`, więc WebView nie ma gdzie narysować swojej nakładki.
- **Kadr zamiast czerni.** Pierwsza klatka wideo jest raz renderowana,
  zapisywana w przeglądarce i pokazywana od razu przy każdym kolejnym
  uruchomieniu. Właściwy film włącza się dopiero, gdy jest gotowy.

Filmy leżą na hoście Home Assistant (`/config/www/animated-background`) i są
serwowane z `/local/...`. Cotygodniowa automatyzacja odświeża je, więc
przeglądarka nie pobiera ich ponownie z internetu.

To fork projektu
[Villhellm/lovelace-animated-background](https://github.com/Villhellm/lovelace-animated-background).
Zobacz [Co zmieniono](#co-zmieniono-w-tym-forku).

## Co zmieniono w tym forku

Ostatnie wydanie upstream (1.3.2) miało już renderer canvas i pomysł na kadr,
ale używało jednego klucza localStorage: kadru pierwszego filmu, jaki kiedykolwiek
się pojawił. Ten fork to poprawia i usuwa pozostałe przyczyny znaku PLAY:

1. **Kadr jest przypisany do URL-a filmu.** Start dashboardu w innym stanie (albo
   po podmianie pliku przez automatyzację) pokazuje pasujący kadr, a nie losową
   starą klatkę.
2. **Kadr jest zapisywany przy starcie, nie tylko w środku odtwarzania.** Ramka
   jest przechwytywana od razu po wczytaniu filmu; losowe próbkowanie w trakcie
   odtwarzania zostało usunięte. Kadr jest zapisywany z URL-em i znacznikiem
   `:selected`.
3. **Zapisany kadr jest używany tylko dla filmu, który jest naprawdę wybrany.**
   Niepasujący kadr nie daje już starej klatki, a czarne tło jest widoczne tylko
   do momentu przywrócenia właściwego kadru.
4. **Brak `crossOrigin` przy wczytywaniu kadru.** Filmy z `/local` są
   same-origin; żądanie ich w trybie `no-cors` było zbędnym szumem.
5. **Natywny `<video>` ma 1x1, jest ukryty i bez kontrolek.** Widoczny element
   wideo w WebView Androida dostaje nakładkę PLAY; tutaj element służy tylko jako
   dekoder.
6. **Cache jest zarządzany lokalnie.** Wpisy CacheStorage są przycinane do
   `max_entries` (domyślnie 32), a mapa kadrów do 3 wpisów, więc cache nie
   rośnie bez końca.
7. **Wersja, która mówi, czym jest.** `1.4.0`; szczegóły w `CHANGELOG.md`.

Reszta - filmy zależne od stanu, `entity`, `state_url`, `video_cache`
i `transparent_panel` - działa tak, jak opisał upstream.

## Wymagania

- Home Assistant OS lub Supervised (instalator potrzebuje `/config`).
- Dodatek **Terminal & SSH** do instalacji jedną komendą (zalecane) albo ręczne
  skopiowanie plików.
- Tablety z Androidem działają; poprawka PLAY była tworzona pod WebView Lenovo
  TB125FU używanego w salonie.
- Może być załadowany tylko jeden skrypt Animated Background. Jeśli HACS
  zainstalował oryginalną integrację/wtyczkę, usuń tamten resource albo nie
  dodawaj tego.

## Instalacja przez HACS (repozytorium własne)

[![Otwórz HACS w swojej instancji Home Assistant.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=AndrewSpec&repository=lovelace-animated-background&category=plugin)

1. Otwórz HACS, z menu z trzema kropkami dodaj
   `https://github.com/AndrewSpec/lovelace-animated-background` jako
   repozytorium własne kategorii **Frontend** (Lovelace).
2. Zainstaluj **Animated Background (local video fork)** i pozwól HACS dodać
   zasób.
3. Uruchom instalator z `--no-js`, żeby dodał tylko lokalne filmy, polecenie
   powłoki i cotygodniową automatyzację:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/AndrewSpec/lovelace-animated-background/main/install.sh)" \
  -s -- --no-js --token "$HA_TOKEN"
```

Jeśli HACS dodał zasób, nie dodawaj ręcznego zasobu z kolejnej sekcji.

## Instalacja (zalecana)

Otwórz **Terminal & SSH** w Home Assistant i uruchom:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/AndrewSpec/lovelace-animated-background/main/install.sh)"
```

Instalator poprosi o długotrwały token dostępowy, żeby utworzyć automatyzację
odświeżania. Token wygenerujesz w **Profil > Bezpieczeństwo > Długotrwałe tokeny
dostępu** jako administrator (API automatyzacji wymaga uprawnień administratora).
Jest używany raz i nie jest zapisywany.

Co robi instalator:

1. kopiuje `update_videos.sh` i `sources.json` do
   `/config/animated-background-haos/`;
2. kopiuje frontend do
   `/config/www/animated-background/animated-background.js`;
3. dopisuje `shell_command.animated_background_update_video` do
   `configuration.yaml` (kopia z datą, potem `ha core check`);
4. pobiera 23 przykładowe filmy;
5. tworzy/aktualizuje cotygodniową automatyzację przez REST API.

Przydatne opcje:

| Opcja | Znaczenie |
| --- | --- |
| `--token TOKEN` | Token, instalacja bez pytań |
| `--url URL` | Adres Home Assistant (domyślnie `http://homeassistant:8123`) |
| `--no-js` | Pomiń kopiowanie frontendu (dla HACS) |
| `--no-videos` | Nie pobieraj filmów teraz |
| `--no-yaml` | Nie edytuj `configuration.yaml`; wypisz snippet |
| `--no-rest` | Nie twórz automatyzacji automatycznie |
| `--skip-ha-check` | Pomiń `ha core check` po edycji YAML |
| `--dry-run` | Pokaż, co by się stało, nic nie zapisuj |
| `-y` | Nie pytaj o potwierdzenie |

Przykład instalacji bez pytań:

```bash
bash -c "$(curl -fsSL https://raw.githubusercontent.com/AndrewSpec/lovelace-animated-background/main/install.sh)" \
  -s -- --token "$HA_TOKEN" --url http://192.168.1.10:8123 -y
```

Instalator jest idempotentny: kolejne uruchomienie nie dubluje wpisu
`shell_command` i nie pobiera ponownie aktualnych filmów.

## Instalacja ręczna

1. Skopiuj `dist/animated-background.js` do
   `/config/www/animated-background/animated-background.js`.
2. Dodaj resource **Ustawienia > Dashboardy > Zasoby**:
   `/local/animated-background/animated-background.js` jako **moduł JavaScript**.
3. Dodaj wpis z
   [`haos/configuration-snippet.yaml`](haos/configuration-snippet.yaml) do
   `configuration.yaml` i przeładuj **Narzędzia deweloperskie > Akcje >
   `shell_command.reload`**.
4. Skopiuj `haos/update_videos.sh` i `haos/sources.json` do
   `/config/animated-background-haos/` i uruchom
   `sh /config/animated-background-haos/update_videos.sh all`.
5. Zaimportuj [`haos/automation.yaml`](haos/automation.yaml) w **Ustawienia >
   Automatyzacje > Importuj** albo wklej w edytorze YAML.
6. Wklej blok `animated_background:` z [`haos/lovelace.yaml`](haos/lovelace.yaml)
   do surowej konfiguracji dashboardu (poziom główny, nie wewnątrz widoku) i
   zmień `entity` na encję, która wybiera film.

## Konfiguracja dashboardu

Konfiguracja znajduje się pod kluczem najwyższego poziomu
`animated_background:` w dashboardzie (surowa konfiguracja), a nie w widoku
ani w karcie. Nie ma integracji ani usługi backendowej:

```yaml
animated_background:
  entity: weather.home
  default_url: /local/animated-background/ypy8bw9fgw1zv2b4htp2.hd.mp4
  transparent_panel: true
  video_cache:
    enabled: true
    refresh_hours: 24
    max_entries: 32
  state_url:
    clear-night: /local/animated-background/<id>.hd.mp4
    cloudy: /local/animated-background/<id>.hd.mp4
```

`entity` wybiera stan; `state_url` mapuje stany na pliki; `default_url` jest
używany dla nieznanych stanów. `transparent_panel: true` robi karty
przezroczyste, żeby wideo było widoczne. Blok obsługuje też klucze upstream
`included_users`, `views` i `groups`; ich kształt YAML opisuje README
upstreamu. Ten fork nie zmienia ich znaczenia.

## Jak działają lokalne filmy

- Pliki nazywają się `<video-id>.hd.mp4`, gdzie `<video-id>` to 20-znakowy
  identyfikator z `haos/sources.json`.
- Są serwowane pod `/local/animated-background/<video-id>.hd.mp4`.
- `update_videos.sh` pobiera przez `curl --fail --location`, odrzuca pliki
  mniejsze niż 32 bajty i bez boxa `ftyp`, zapisuje do pliku `.part` i zmienia
  nazwę dopiero, gdy zawartość jest poprawna. Nieudane odświeżenie zostawia
  poprzedni plik, więc chwilowy brak internetu nie psuje tła.
- Automatyzacja działa **w każdą niedzielę o 04:15** i sprawdza wszystkie 23
  identyfikatory. Używa `If-Modified-Since`, więc niezmienione pliki zwracają
  304 i nie są pobierane ponownie.
- Aby dodać film, dopisz jego id do `sources.json`, uruchom
  `sh /config/animated-background-haos/update_videos.sh <id>` i wskaż lokalny
  URL w karcie.

## Tablet z Androidem: pierwszy start

Znak PLAY pochodzi z natywnego elementu mediów. Ten fork go usuwa, ale kadr
istnieje dopiero po pierwszym udanym przechwyceniu klatki:

1. Wymuś zatrzymanie aplikacji **Home Assistant** (nie tylko zamknij).
2. Otwórz dashboard i pozwól filmowi zagrać przez kilka sekund.
3. Odśwież. Kadr powinien pojawić się od razu, a film po chwili.
4. Jeśli po wyczyszczeniu danych WebView kadru brakuje, powtórz krok 2.

Pierwsza klatka jest renderowana do 1920 px jako JPEG (jakość 0.92 lub 0.86,
gdy data URL przekracza 1 mln znaków). Jeden kadr to zwykle 80-200 kB
localStorage; fork trzyma 3 ostre kadry i 32 filmy w cache, więc rozmiar jest
ograniczony.

## Automatyzacja

To zwykła automatyzacja Home Assistant, więc jest widoczna, edytowalna i ma
ślady:

```yaml
triggers:
  - trigger: time
    at: "04:15:00"
conditions:
  - condition: time
    weekday: [sun]
actions:
  - repeat:
      for_each: [<23 ids>]
      sequence:
        - action: shell_command.animated_background_update_video
          data:
            video_id: "{{ repeat.item }}"
          response_variable: result
        - if:
            - condition: template
              value_template: "{{ result.returncode != 0 }}"
          then:
            - action: system_log.write
              ...
```

Błędy trafiają do **Ustawienia > System > Logi** (logger
`animated_background.download`) i nigdy nie podmieniają działającego pliku.

## Rozwiązywanie problemów

| Objaw | Przyczyna / rozwiązanie |
| --- | --- |
| PLAY nadal jest | Załadowane są dwa skrypty (HACS + ten) albo aplikacja nie została wymuszenie zatrzymana. Sprawdź stronę Zasobów. |
| Czarny ekran na starcie | Nie zapisano jeszcze kadru; otwórz dashboard raz i pozwól filmowi zagrać. |
| 404 dla `/local/animated-background/...` | Filmy nie zostały pobrane albo `/config/www` to nie `/local`. Uruchom downloader i sprawdź `http://<ha>:8123/local/animated-background/<id>.hd.mp4`. |
| Filmy się nie odświeżają | Sprawdź ślad automatyzacji i wpis w Logach `animated_background.download`. Uruchom shell command ręcznie w Narzędziach deweloperskich. |
| Brak usługi `shell_command` | Przeładuj `shell_command` albo zrestartuj Home Assistant. |
| Cache rośnie | `video_cache.max_entries` domyślnie 32; zmniejsz, jeśli tablet ma mało miejsca. |

## Pliki

```
dist/animated-background.js          frontend (resource Lovelace)
haos/install.sh                      instalator wywoływany przez install.sh
haos/update_videos.sh                downloader lokalnych filmów
haos/sources.json                    domyślne id, grupy stanów, 23 id
haos/lovelace.yaml                   przykładowa konfiguracja karty
haos/automation.yaml                 cotygodniowa automatyzacja
haos/configuration-snippet.yaml      wpis shell_command
haos/tests/                          testy instalatora
tests/                               testy frontendu (node --test)
install.sh                           jednolinijkowy downloader
```

## Rozwój

```bash
node --test tests/animated-background.test.cjs
python3 -m unittest discover -s haos/tests -v
node --check dist/animated-background.js
bash -n haos/install.sh install.sh
shellcheck haos/install.sh install.sh haos/update_videos.sh
```

Frontend to jeden moduł ES bez kroku budowania; `dist/` jest tym, co jest
serwowane. Tak zostaje - pipeline budowania utrudniłby instalację jedną komendą
i dystrybucję przez HACS.

## Podziękowania i licencja

- Upstream: [Villhellm/lovelace-animated-background](https://github.com/Villhellm/lovelace-animated-background).
- Repozytorium upstream nie zawiera pliku licencji. Fork zachowuje oryginalne
  podziękowania i publikuje zmodyfikowany kod z uznaniem pracy autora; jeśli
  jesteś autorem upstreamu i chcesz to zmienić, otwórz issue. Szczegóły w
  [`NOTICE.md`](NOTICE.md).
- Przykładowe filmy są hostowane na CDN flixel i nie są częścią
  tego repozytorium; instalator pobiera je w czasie działania.
