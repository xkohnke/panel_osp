# Panel OSP

Aplikacja przeglądarkowa do zarządzania jednostką Ochotniczej Straży Pożarnej. Działa na jednym komputerze z Windows i jest dostępna z innych urządzeń w tej samej sieci lokalnej.

## Uruchomienie na Windows

1. Zainstaluj [Node.js LTS](https://nodejs.org).
2. Sklonuj to repozytorium na komputer jednostki.
3. Kliknij dwukrotnie `start.bat`. Przy każdym uruchomieniu skrypt instaluje zależności npm i aktualizuje je do nowszych zgodnych wersji. Jeśli panel już działa, skrypt tylko otworzy przeglądarkę.
4. Przy pierwszym uruchomieniu ustaw nazwę jednostki i hasło szyfrujące dane. Przy kolejnych startach aplikacja prosi o to samo hasło.
5. Jeśli na ekranie odblokowania nie znasz hasła, przywróć kopię `.ospbak` albo na komputerze jednostki wybierz **Rozpocznij od nowa**.
6. Na innych urządzeniach w tej samej sieci otwórz **Adres dla innych urządzeń** pokazany w zakładce **Ustawienia**, np. `http://192.168.1.20:3780`.
7. Jeśli kod QR otwiera zły adres, w **Ustawieniach** wybierz właściwy adres używany w kodach QR.

Jeśli Windows zapyta o zaporę, zezwól Node.js na dostęp do sieci prywatnej. Port domyślny to `3780`.

## Funkcje

- Ekran startowy: zbliżające się badania lekarskie, zadania i zgłoszenia awarii sprzętu
- Ewidencja członków z kartą, zdjęciem, składką, szkoleniami i wyposażeniem
- Akcje ratowniczo-gaśnicze z uczestnikami i drukowaniem wniosku o ekwiwalent
- Wygląd wniosku o ekwiwalent można edytować wizualnie albo jako kod HTML
- Inwentarz z numerem identyfikacyjnym, kodem QR i możliwością przypisania jednego przedmiotu wielu osobom
- Zgłoszenia usterek z imieniem i nazwiskiem osoby zgłaszającej
- Logo jednostki jako ikona aplikacji
- Szyfrowane dane, pobieranie kopii, przywracanie z pliku i backup do wskazanego folderu
- Aktualizacja jednym kliknięciem z repozytorium GitHub
- Stopka z kontaktem i odnośnikiem do GitHuba

Badania lekarskie mają na razie pole „ważne do”. Szczegółowy obieg badań oraz osobna zakładka wyposażenia zostaną rozbudowane później.

## Dane i kopie

Dane są zapisywane w zaszyfrowanym pliku `data/osp.vault`. Hasło nie jest przechowywane. Bez hasła nie da się odczytać bazy ani kopii `.ospbak`.

W **Ustawieniach** można:

- wgrać logo jednostki i ustawić je jako ikonę aplikacji
- wkleić kod HTML wniosku o ekwiwalent
- pobrać kopię zapasową
- przywrócić dane z wcześniej zapisanego pliku
- wskazać folder, do którego aplikacja zapisze backup

## Aktualizacja

W **Ustawieniach** kliknij **Aktualizuj z GitHub**. Komputer musi mieć `git`, dostęp do repozytorium i uprawnienia do pobrania zmian. Po aktualizacji aplikacja uruchamia się ponownie. Dane jednostki w folderze `data` zostają na miejscu. Jeśli okno aplikacji zamknęło się po aktualizacji, kliknij ponownie `start.bat`.

Jeśli starsza wersja pokazuje błąd `Not possible to fast-forward`, w folderze aplikacji wykonaj jednorazowo:

```bat
git fetch origin main
git checkout -B main origin/main
```

Potem uruchom aplikację ponownie. To ustawia pliki programu na wersję z GitHuba i nie usuwa folderu `data`.

## Uruchomienie deweloperskie

```bash
npm install
npm start
npm test
```
