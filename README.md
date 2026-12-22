# Partition Tools by Paker – Twoje dyski jak na dłoni

[English](README.en.md)

Darmowy program (GPL v3) do partycji w Windows 10/11, bez konta.

## Co potrafi (0.3)
- mapa dysków i partycji, szczegóły, raport tekstowy,
- tworzenie, usuwanie i formatowanie partycji (NTFS, exFAT, FAT32), litery dysków,
- powiększanie i zmniejszanie partycji NTFS (powiększanie o wolne miejsce zaraz za partycją),
- zainicjowanie pustego dysku (GPT/MBR),
- konwersja MBR ↔ GPT dysku z danymi bez kasowania plików (z kopią starej tablicy i przywracaniem),
- konwersja dysku z Windows z MBR na GPT (przez MBR2GPT; potem trzeba przełączyć BIOS na UEFI).

Zmiany trafiają do kolejki z podglądem i są wykonywane dopiero po „Zastosuj”. Partycji systemowych, EFI, MSR i odzyskiwania program nie usuwa ani nie formatuje.
Przed zmianami na partycjach miej kopię ważnych danych.

## Bezpieczeństwo kolejki

Przed każdym zapisem program ponownie odczytuje dyski i weryfikuje plan,
numer seryjny / UniqueId, rozmiar i, jeśli dostępny, GUID partycji.
Brak jednoznacznego identyfikatora lub niekompletny odczyt blokuje zapis.
Kolejka nie jest automatycznie powtarzana po błędzie.

W katalogu danych aplikacji powstaje lokalny plik `operations.jsonl`. Zawiera
identyfikator przebiegu, plan, rozpoczęte i zakończone kroki oraz wynik; zapis
jest synchronizowany przed każdą operacją. Brak wpisu zakończenia po rozpoczęciu
kroku oznacza niepewny stan, nie dowód braku zmian. Dziennik zawiera metadane
dysków i partycji (przechowuj go prywatnie). Nie jest kopią zapasową, a
przerwane operacje formatowania/usuwania nie mają automatycznego rollbacku.
Po błędzie odśwież dyski i sprawdź stan przed podjęciem dalszych działań.

Sprawdzenie identyfikatorów nie eliminuje wszystkich wyścigów sprzętowych
między weryfikacją i zapisem. Nie odłączaj dysków w trakcie pracy. Testy
kolejki używają wyłącznie symulowanych dysków; test VHD uruchamiaj na
wydzielonym środowisku testowym.

## Menu kontekstowe (0.3.13)
Kliknij prawym przyciskiem dysk, partycję na mapie lub w tabeli albo wolny obszar. Menu otwiera operacje właściwe dla wskazanego obiektu; przyciski niedostępne pokazują powód blokady. Każda akcja w menu ma własną ikonę pomocniczą w obu motywach; pełne etykiety, wyróżnienie akcji destrukcyjnych i obsługa klawiaturą pozostają zachowane. Skrót Shift+F10 / klawisz menu, strzałki i Escape działają z klawiatury. Zmiana etykiety nie formatuje woluminu. Sprawdzenie tablicy odczytuje podstawową MBR/GPT, porównuje granice z Windows i sprawdza sumy kontrolne podstawowej GPT. Nie sprawdza systemu plików, sektorów danych ani zapasowego nagłówka GPT i niczego nie naprawia.

## Diagnostyka (0.3.14)
- Menu dysku: **Diagnostyka SMART / NVMe (Windows)** — rzeczywiste liczniki `Get-StorageReliabilityCounter -Disk`, dostępność zależy od nośnika, mostka USB i sterownika. Niepełne dane oznaczone kreską, brak wsparcia nie jest błędem dysku ani oceną jego zdrowia. Nie jest to pełny dziennik ATA SMART/NVMe.
- **Test odczytu powierzchni** — szybka próbka do 32 bloków 1 MiB rozmieszczonych na dysku lub pełny sekwencyjny odczyt. Otwiera urządzenie wyłącznie w trybie `r`, pokazuje postęp, można zatrzymać po zakończeniu bieżącego odczytu. Przy błędzie zatrzymuje się i raportuje zakres bajtów, bez kolejnych prób. Nie potwierdza integralności plików i nie naprawia sektorów. Na dysku z objawami uszkodzenia najpierw zabezpiecz dane; pełny odczyt może potrwać wiele godzin i obciąża nośnik.
- **Otwórz w Eksploratorze** — dostępne dla zamontowanej, widocznej partycji posiadającej literę; weryfikuje tożsamość dysku, granicę partycji i literę na świeżym odczycie.
- Diagnostyka blokuje równoległą modyfikację partycji w programie. Skan nie gwarantuje wykrycia wszystkich problemów ani natychmiastowego przerwania zawieszonego odczytu sterownika.

## Obraz sektorowy dysku (0.3.15)
- W menu dysku: **Utwórz obraz dysku (SHA-256)**. Źródło musi być offline lub oznaczone przez Windows jako tylko do odczytu, bez aktywnego systemu Windows. Funkcja tworzy kopię wszystkich sektorów w pliku RAW `.img` i osobny raport SHA-256 JSON. Nie jest to migawka aktywnego systemu.
- Nowy plik powstaje na innym, podstawowym dysku NTFS. Wymaga wolnego miejsca o rozmiarze całego źródła, nie obsługuje udziałów sieciowych ani punktów montowania folderów. Program nie nadpisuje istniejących plików. Odczyt źródła jest wyłącznie w trybie `r`.
- Po zapisaniu obraz jest ponownie odczytany i porównany SHA-256; publikacja końcowej nazwy jest możliwa tylko po weryfikacji. Przerwane kopie pozostają wyraźnie oznaczone `.partial`. Obraz może zawierać dane prywatne i usunięte pliki. Przenoszenie obrazu na inny fizyczny dysk i przywracanie nie zostały jeszcze wdrożone.

## PS-009 – obrazy wybranych partycji (etap testowy)
- Z menu dysku, partycji lub paska operacji wybierz **Obrazy wybranych partycji**. Lista pokazuje rozmiary, system plików, zajęte/wolne miejsce (jeśli Windows je podaje) oraz pierwszy i ostatni LBA. Wybrane partycje są kopiowane sektorowo, łącznie z wolną przestrzenią.
- W tym etapie źródłem jest wyłącznie podstawowy, wirtualny dysk GPT/MBR typu Windows File Backed Virtual w stanie offline lub tylko do odczytu. Wymagany jest odczytywalny, jednoznaczny układ partycji i sektor logiczny 512/4096 B; aktywny system, dyski fizyczne, dynamiczne, rozszerzone/logiczne MBR oraz nierozpoznane typy są wykluczone. Jeżeli Windows nie udostępnia układu offline, operacja jest blokowana. Nie odblokowujemy BitLockera ani nie odszyfrowujemy danych.
- Wybierz lokalny folder na innym, podstawowym dysku NTFS. W nowym unikalnym podfolderze zapisujemy osobny plik `.pimg` i raport `.pimg.sha256.json` dla każdej wybranej partycji (format raportu `paker-raw-partition-v1`, oryginalny offset i długość, rozmiar sektora, LBA, identyfikatory źródła). Sprawdzamy pojemność dla sumy zakresów, tożsamość dysków i granice przed odczytem i przed publikacją. Dane mogą zawierać prywatne lub usunięte informacje; raport nie jest podpisany. Oddzielny dysk logiczny nie musi oznaczać oddzielnego fizycznego nośnika.
- Kopie są ponownie w pełni odczytywane i weryfikowane SHA-256; nie nadpisujemy istniejących plików. Przy błędzie/zatrzymaniu nie przechodzimy do następnej partycji, pozostawiamy plik częściowy i pokazujemy ukończone kopie oraz te nierozpoczęte. Brak zapisanego raportu oznacza nieukończoną operację. Nie jest to atomowa kopia wszystkich partycji; zakaz zmiany/dołączania dysku w trakcie.
- `.pimg` nie jest obrazem całego dysku ani dyskiem rozruchowym; nie zmieniaj rozszerzenia na `.img`. Dotychczasowy analizator RAW i RAW→VHD nie obsługują tego formatu. Nie ma VSS, automatycznego doboru partycji systemowych, przywracania do istniejącego lub fizycznego celu, klonowania, odzyskiwania usuniętych plików ani gwarancji rozruchu.
- Testy jednostkowe na plikach kontrolnych sprawdzają GPT/MBR, sektor 512/4096, wybór zakresów, pełne porównanie danych i sum, anulowanie, błąd I/O, kolizję, pojemność i zmianę układu; test Windows używa oddzielnych VHD i porównuje zakres obrazu z kopią całego dysku. Pełny test VM/BitLocker/4Kn, odłączenie podczas operacji i symulacja zaniku zasilania pozostają przed dalszym rozszerzeniem zakresu.

## Odczyt danych z obrazu .pimg przez nowy VHD (0.3.22)
- Oddzielna funkcja **PIMG → VHD…** przyjmuje wyłącznie zapisane obrazy .pimg zwykłych partycji danych MBR typu 0x07 lub GPT Basic Data z NTFS, sektorem 512 B, prawidłowym raportem SHA-256 i zgodnym sektorem startowym NTFS. Partycje EFI/MSR/Recovery/innych typów GPT, 4Kn, BitLocker, exFAT oraz nierozpoznane lub niespójne metadane są blokowane.
- Tworzy wyłącznie nowy plik stałego VHD na lokalnym podstawowym woluminie NTFS. Zachowuje offset i bajty partycji, dodaje nową sygnaturę MBR albo nowe identyfikatory GUID dysku i partycji GPT, ochronny MBR oraz obie tablice GPT (nagłówki i CRC wpisów sprawdzane ponownie po odczycie); nie tworzy partycji rozruchowej i nie zapisuje na dysku fizycznym. Pusta przestrzeń w VHD jest zapisywana zerami; plik może być znacznie większy od .pimg, jeśli oryginalna partycja znajdowała się daleko od początku dysku.
- Sprawdzamy ponownie identyfikatory źródłowego pliku i miejsca docelowego, SHA-256 zakresu danych oraz całego nowego VHD; format raportu `paker-partition-vhd-v1` jest odrębny. Żadnego automatycznego montowania ani nadpisywania. Przed ręcznym dołączeniem VHD odłącz oryginał i użyj trybu tylko do odczytu.
- Nie jest to migracja systemu, odzyskiwanie usuniętych plików ani kontrola spójności NTFS. VSS, przywracanie na dowolny nośnik, GPT/4Kn i wersje rozruchowe pozostają poza tym etapem.

## Analiza i odczyt obrazu RAW (0.3.16)
- Przycisk **Otwórz obraz RAW…** otwiera ukończone pliki `.img` wyłącznie w trybie odczytu, bez montowania ich przez system. Wybierz 512 lub 4096 B, albo automatycznie rozmiar sektora z raportu; bez poprawnego raportu domyślnie przyjmujemy 512 B.
- Podgląd podstawowej MBR (w tym łańcucha EBR) lub podstawowej GPT z zakresami partycji, rozmiarem i LBA. Odrzuca nieprawidłowe granice, nakładanie i odczyty poza plikiem. Nie weryfikuje pełnego systemu plików ani zapasowej GPT.
- Opcjonalne przeliczenie SHA-256 całego pliku i porównanie z plikiem `.img.sha256.json` w formacie Paker. Brak lub błąd raportu nigdy nie jest oznaczany jako zgodność; porównanie nie jest uwierzytelnieniem raportu. Przy zmianie pliku odczyt jest odrzucany. Można zatrzymać długą weryfikację.
- Podgląd HEX do 512 bajtów od wybranego offsetu w obrębie obrazu, w trybie wyłącznie do odczytu. Nie jest edytorem sektorów; nie montuje partycji i nie odzyskuje plików.
- Testy na plikach RAW MBR/GPT (512 i 4096 B), błędy sumy, zmieniony raport, uszkodzone granice, przerwanie i brak zapisu; test obrazu faktycznie wyeksportowanego z wirtualnego dysku Windows.

## Przywracanie obrazu RAW do nowego VHD (0.3.17)
- Przycisk **RAW → VHD…** tworzy nowy, stałorozmiarowy dysk wirtualny `.vhd` z ukończonego `.img` i poprawnego raportu SHA-256 Paker. Obsługiwane obrazy od 3 MiB do 2040 GiB z sektorem 512 B; 4Kn i VHDX wymagają innej implementacji.
- Format [Microsoft VHD](https://www.microsoft.com/en-us/download/details.aspx?id=23850) zachowuje wszystkie sektory; na końcu dopisywana jest stopka formatu. Suma danych dokładnie odpowiada źródłowemu RAW, a ponowny odczyt weryfikuje zawartość i stopkę. Raport JSON przechowuje SHA-256 danych oraz całego pliku VHD. Raport nie jest podpisany kryptograficznie.
- Cel to nowy plik na lokalnym podstawowym NTFS z wystarczającą ilością miejsca. Brak nadpisywania; przerwane kopie pozostają `.partial`. Nie ma surowych zapisów na fizyczne dyski ani automatycznego montowania. Weryfikacja przed publikacją obejmuje tożsamość docelowego woluminu, pliku RAW i raportu; nie jest ochroną przed dowolną złośliwą manipulacją innymi procesami.
- Można dołączyć VHD ręcznie w Windows w trybie [tylko do odczytu](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/attach-vdisk). Oryginał i VHD mają te same identyfikatory tablicy/partycji; przed dołączeniem kopii najlepiej odłączyć oryginał. Nie gwarantujemy rozruchu Windows z VHD. Obraz może zawierać prywatne lub usunięte dane.
- Testy obejmują stopkę VHD, pełne porównanie SHA-256, przerwanie, kolizję nazw, błędne raporty, nieobsługiwaną geometrię, zmianę pliku oraz dołączenie powstałego VHD w Windows wyłącznie do odczytu na izolowanych dyskach wirtualnych.

## Graficzna zmiana rozmiaru (0.3.19)

- Wybierz partycję i **Zmień rozmiar** (także z prawego przycisku myszy). Przeciągaj uchwyt na prawej krawędzi. Pasek pokazuje zajęte miejsce, wolne miejsce w partycji i nieprzydzielone miejsce bezpośrednio za nią; obok widoczny jest poprzedni i planowany rozmiar.
- Pole MB, przyciski Minimum/Maksimum/Przywróć rozmiar oraz klawisze strzałek (Shift: większy krok), Home/End dają dokładną kontrolę. Podgląd nie zapisuje na dysku; **Dodaj do kolejki** oraz **Zastosuj** działają jak wcześniej.
- Na istniejącej partycji zakres jest przecięciem rzeczywistej geometrii, zajętego miejsca oraz ograniczeń Windows. Brak wyniku kontroli blokuje zmianę. Dla niezastosowanych zmian kolejki zakres jest symulacją kontrolowaną ponownie przez Windows przy wykonaniu.
- Obsługiwany jest dotychczasowy mechanizm zmiany rozmiaru, nie przenoszenie początku partycji ani przesuwanie danych przed partycją. Mechanizm nie znosi blokad partycji chronionych i BitLockera.

## Kontrola planu przywracania dysku (0.3.18)
- W menu dysku: **Sprawdź plan przywracania RAW**. Wstępna kontrola wyłącznie do odczytu; brak fizycznego zapisu. Porównuje pojemność, sektor logiczny, stan offline, RAW bez partycji i blokuje systemowe oraz tylko do odczytu nośniki. RAW nie jest dowodem braku danych – nie czyść dysku w celu wykonania testu.
- Na kwalifikującym się celu ponownie liczy SHA-256 całego obrazu z raportem Paker, analizuje podstawową tablicę partycji i sprawdza aktualny odczyt Windows. Raport nie jest podpisany; nie zastępuje kopii ważnych plików.
- Natywna diagnostyka otwiera uchwyt `PhysicalDriveN` wyłącznie z `GENERIC_READ`, korzysta z kontrolnych IOCTL Windows dla numeru urządzenia, długości, geometrii, atrybutów offline i read-only, numeru seryjnego oraz GUID (gdy sterownik je udostępnia). Brak danych, niezgodność, nieunikalny cel lub zmiana tożsamości blokuje plan. Numer urządzenia może się zmienić po odłączeniu. Nawet zaliczony plan nie upoważnia do fizycznego zapisu.
- Silnik sektorowego przywracania jest testowany na zwykłych plikach: pełna weryfikacja źródła **przed pierwszym zapisem**, wymagane kontrolery tożsamości, trwały wpis przed zapisem, kontrola zapisu i odczyt weryfikacyjny; przerwanie po próbie zapisu oznacza potencjalnie zmieniony cel, bez automatycznego rollbacku. Nie jest podłączony do fizycznego zapisu w interfejsie.
- Testy izolowane VHD Windows sprawdzają faktyczne odczyty uchwytów urządzeń i plan dla oddzielnego VHD offline. Kolejny etap to natywna obsługa stałego uchwytu zapisu, ścisła weryfikacja i testy na VHD przed dopuszczeniem rzeczywistych nośników.

## Plan funkcjonalny – narzędzie serwisowe klasy DiskGenius
- P0: menu, obsługa błędów, bezpieczna identyfikacja dysków, VHD i testy interfejsu.
- P1: przesuwanie, dzielenie i łączenie partycji, zmiana rozmiaru z wolnym miejscem przed partycją, tryb offline/WinPE; klonowanie dysków i partycji oraz migracja Windows; obrazy i weryfikacja kopii.
- P2: odzyskiwanie skasowanych plików/partycji na inny nośnik, skan tylko do odczytu, podgląd danych, obsługa EXT2/3/4, APFS/HFS+ (zależnie od biblioteki i licencji), pełne atrybuty SMART/NVMe, wykres odczytu i raport (podstawowe liczniki i test odczytu wdrożone w 0.3.14).
- P3: kontrolowana naprawa systemu plików/tablicy, tworzenie pendrive serwisowego, bezpieczne usuwanie danych z uwzględnieniem ograniczeń SSD; asystent AI do oceny ryzyka i diagnozy, bez autonomicznych zapisów.
Żadna z tych zaawansowanych funkcji nie jest oznaczona jako dostępna przed implementacją i testami. Nie wykonuj operacji na ważnych dyskach bez sprawdzonej kopii. Konwersja ma ograniczenia i może zmienić identyfikatory dysku/partycji; nie stanowi gwarancji rozruchu.

## Rozwój
```
cd desktop && npm install && npm test && npm start
```

## Standard

Program trzyma się [standardu programów Paker](https://jkusa87-art.github.io/STANDARD.md): instalator, ikona i animacja, 14 języków, motyw, pasek banerowy.

