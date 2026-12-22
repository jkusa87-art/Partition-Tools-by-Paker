## 0.3.23 – porządek ze skrótami i linkami

- Dezinstalator usuwa skróty programu z pulpitu i menu Start, a obce zostawia. Linki i dolny pasek prowadzą na pakersoft.com. Lista programów na pasku znów się odświeża.
- The uninstaller removes the program’s shortcuts from the desktop and Start menu and leaves others alone. Links and the bottom bar point to pakersoft.com. The program list in the bar refreshes again.

## 0.3.22 – obraz zwykłej partycji GPT/NTFS do nowego VHD

- Poza MBR obsługiwany jest zapisany obraz .pimg jednej zwykłej partycji GPT Basic Data / NTFS, sektor 512 B. Oryginalny zakres i pełna zawartość, nowe identyfikatory dysku i partycji, ochronny MBR, primary/backup GPT i weryfikowane obie sumy CRC, SHA-256 danych i całego pliku.
- Wyłącznie nowy lokalny plik VHD bez automatycznego montowania i bez nadpisywania. Nie obejmuje EFI/MSR/Recovery, BitLockera, 4Kn, VSS, klonowania ani rozruchu; przed ręcznym dołączeniem odłącz oryginał i użyj trybu tylko do odczytu. Nie jest sprawdzaniem spójności NTFS.
- Ograniczony kolejny etap PS-009; nie jest kompletnym systemem kopii zapasowych.

## 0.3.21 – odczyt danych z obrazu partycji przez nowy VHD

- Odrębna funkcja PIMG → VHD tworzy nowy plik VHD z jednej zwykłej partycji MBR/NTFS o sektorze 512 B i prawidłowym raporcie SHA-256. Zachowuje oryginalny offset i bajty partycji, tworzy nową sygnaturę dysku bez aktywnej partycji i sprawdza sumy po ponownym odczycie.
- Bez automatycznego montowania, nadpisywania i bez zapisu do fizycznych urządzeń. Oryginał należy odłączyć, a gotowy VHD ręcznie dołączyć tylko do odczytu. Nie obejmuje GPT, 4Kn, BitLockera, VSS, migracji ani przywracania rozruchu.
- Drugi ograniczony etap PS-009; nie jest kompletnym systemem kopii zapasowych ani sprawdzaniem spójności systemu plików.

## 0.3.20 – ikony menu i obrazy wybranych partycji wirtualnych

- W menu kontekstowym dysku, partycji i wolnego obszaru każda dostępna pozycja ma własną ikonę pomocniczą. Zachowane etykiety, obsługa klawiaturą, jasny/ciemny motyw oraz blokady, potwierdzenia i kolejka operacji (PS-013).
- Nowy asystent tworzenia osobnych obrazów sektorowych `.pimg` wybranych partycji. Tylko Windows, podstawowe dyski wirtualne GPT/MBR offline lub tylko do odczytu, nowy folder na odrębnym lokalnym woluminie NTFS. Granice LBA, postęp, możliwość przerwania i ponowny odczyt z weryfikacją SHA-256. Raport ma odrębny format; obrazu partycji nie można używać jako obrazu całego dysku.
- Ograniczony pierwszy etap PS-009: nie obejmuje VSS, obrazu aktywnego systemu Windows, pełnej atomowości zestawu, przywracania partycji, migracji, klonowania, kopii plikowych, harmonogramu ani nośnika ratunkowego. Nie otwiera fizycznych źródeł na potrzeby obrazowania wybranych partycji, nie odblokowuje BitLockera. Raporty mogą zawierać prywatne metadane; obrazy mogą zawierać także usunięte dane.
- Testy logiki zakresów i integralności, błędów I/O i przerwania, interfejsu Chromium w obu motywach oraz odczytu izolowanego VHD MBR w Windows. 4096 B sprawdzono na plikach kontrolnych, nie na fizycznym 4Kn. Żadnego testowego zapisu na fizycznym dysku użytkownika.

## 0.3.19 – graficzna zmiana rozmiaru partycji

- Interaktywna mapa zajętej przestrzeni, wolnego miejsca wewnątrz i nieprzydzielonego miejsca bezpośrednio za partycją. Przeciągany prawy uchwyt, pole MB i skróty klawiaturowe, przyciski minimum, maksimum, reset i podgląd rozmiarów na żywo.
- Zakres uwzględnia rzeczywistą geometrię, zajęte miejsce oraz minimalny i maksymalny rozmiar z Windows. W razie błędu odczytu istniejącej partycji zapis do kolejki jest zablokowany; dla operacji oczekujących zakres jest tylko symulacją.
- Kolejka, kontrole sprzętowe i ponowna walidacja Windows przed zapisem pozostają bez zmian. Nie dodano fizycznego przesuwania początku partycji. Jasny/ciemny motyw oraz 14 języków.
- Testy logiki i interfejsu; dotychczasowe operacje zapisu sprawdzane na izolowanych VHD w Windows.

## 0.3.18 – sprawdzenie planu przywracania RAW

- Nowe menu dysku: kontrola zgodności źródłowego obrazu RAW z dyskiem docelowym, stanu offline, rozmiaru sektora, pojemności i sumy SHA-256. Natywne dane uchwytu Windows (tylko odczyt) uzupełniają kontrolę tożsamości.
- Chroni dyski systemowe; jawnie informuje, co blokuje plan. Nie czyści ani nie formatuje dysku. Nawet po zaliczeniu kontroli zapis na fizyczny dysk jest **niedostępny**.
- Przygotowany i przetestowany na plikach silnik sektorowy: weryfikacja przed zapisem, wymagane kontrole tożsamości, dziennik, postęp, pełny odczyt weryfikacyjny oraz oznaczenie niepewnej częściowej operacji. Natywny zapis nie jest jeszcze podłączony.
- Testy odczytu uchwytu i planowania na izolowanych dyskach VHD; brak testów na fizycznych dyskach użytkowników.

## 0.3.17 – odtwarzanie obrazu do nowego wirtualnego dysku VHD

- Konwersja RAW `.img` z prawidłowym raportem SHA-256 Paker do nowego stałorozmiarowego `.vhd`. Sektor 512 B, 3 MiB–2040 GiB, lokalny wolumin NTFS; bez nadpisywania ani montowania.
- Kopia wszystkich sektorów, standardowa stopka VHD, ponowny odczyt, kontrola danych i SHA-256 całego pliku. Raport JSON z obydwiema sumami, przerwanie i oznaczone pliki `.partial`.
- Testy na plikach i ponowne dołączenie utworzonego VHD w izolowanym środowisku testowym Windows w trybie tylko do odczytu.
- Nie jest to jeszcze zapis obrazu na rzeczywisty dysk, VHDX, migracja aktywnego systemu Windows ani odzyskiwanie skasowanych plików. Kopia zachowuje identyfikatory oryginalnych partycji; nie montuj jednocześnie oryginału i kopii. Raport nie potwierdza autentyczności danych.

## 0.3.16 – analiza obrazów RAW i podgląd HEX

- Otwieranie plików `.img` bez montowania lub zapisu. Podgląd podstawowych tablic MBR/GPT (512/4096 B), zakresów partycji, typów i LBA.
- Opcjonalna weryfikacja całego pliku SHA-256 z raportem Paker, z osobnymi wynikami zgodności, niezgodności, braku i uszkodzenia raportu. Podgląd HEX 512 B od wybranego offsetu.
- Pliki zmienione podczas odczytu, niebezpieczne granice tablicy i błędne offsety są odrzucane. Testy na syntetycznych plikach oraz obrazach VHD na Windows.
- Nie jest to jeszcze montowanie obrazu, edytor HEX, przywracanie danych ani pełna kontrola systemu plików i zapasowego GPT. Raport SHA-256 nie ma podpisu autentyczności.

## 0.3.15 – obraz sektorowy z weryfikacją SHA-256

- Tworzenie obrazu RAW `.img` z dysku offline lub tylko do odczytu, z wykluczeniem aktywnego dysku systemowego. Kopia na nowy plik na innym podstawowym dysku NTFS, bez nadpisywania.
- Ponowny odczyt pliku, sprawdzenie SHA-256, raport JSON, pliki częściowe oznaczone `.partial`, możliwość zatrzymania.
- Testy blokad źródła i celu, przerwania i błędu źródła, braku nadpisania pliku i porównania sum kontrolnych. Test na oddzielonych wirtualnych dyskach Windows.
- To **nie jest jeszcze klonowanie dysk-do-dysku ani migracja Windows**. Źródło musi być stabilne; obraz może zawierać prywatne dane i usunięte pliki.

## 0.3.14 – diagnostyka i odczyt powierzchni

- Nowe menu dysku: liczniki kondycji Windows Storage (temperatura, zużycie, czas pracy, błędy), bez udawania pełnego raportu SMART/NVMe, gdy sterownik nie udostępnia danych.
- Szybki skan próbkowy lub pełny sekwencyjny test odczytu, pasek postępu, zatrzymanie po bieżącym odczycie, raportowanie zakresu błędu bez ponawiania. Brak zapisu na wybranym dysku.
- Otwieranie zamontowanej partycji w Eksploratorze po ponownej identyfikacji.
- Testy jednostkowe danych diagnostycznych, przerwania, pełnego i próbkowego odczytu, testy interfejsu oraz VHD. Nie oznacza to sprawdzenia wszystkich modeli fizycznych dysków.
- Klonowanie, przesuwanie i odzyskiwanie pozostają w planie. Najpierw zabezpiecz dane; długie testy odczytu mogą obciążyć uszkodzony nośnik.

## 0.3.13 – menu kontekstowe i diagnostyka

- Prawy przycisk na mapie dysków, w tabeli, na dysku i na wolnym miejscu; menu klawiaturowe Shift+F10, obsługa jasnego i ciemnego motywu.
- Zmiana etykiety istniejącego woluminu bez formatowania, z kolejką i potwierdzaniem wyniku.
- Sprawdzanie podstawowej tablicy partycji MBR/GPT i porównanie granic z Windows (tylko odczyt, nie test powierzchni ani pełna naprawa).
- Blokady zapisu w menu dla dysków offline, tylko do odczytu, bez unikalnej tożsamości i chronionych partycji; poprawka tworzenia pierwszej partycji i zapytań o rozmiar.
- Testy regresji kolejki, walidacji etykiet, odczytu tablic, interfejsu i wirtualnego dysku.
- To nie jest jeszcze pełny odpowiednik DiskGenius. Przesuwanie, klonowanie, odzyskiwanie danych i SMART pozostają w planie.

**Przed zmianami na dyskach zrób kopię ważnych danych.**

## 0.3.12 – bezpieczeństwo operacji dyskowych

- Trwały dziennik kolejki z informacją o wykonanych, przerwanych i niepewnych operacjach.
- Powtórna weryfikacja tożsamości dysku przed każdym krokiem; przerwanie przy zmianie urządzenia.
- Testy symulowane na Windows i Linux oraz test wirtualnego dysku.
- Nie wznawiaj automatycznie operacji po awarii; sprawdź stan dysku i kopię zapasową.

- tworzenie, usuwanie i formatowanie partycji (NTFS, exFAT, FAT32),
- litery dysków,
- powiększanie i zmniejszanie partycji NTFS,
- zainicjowanie pustego dysku (GPT/MBR),
- **nowe w 0.3:** konwersja MBR ↔ GPT dysku z danymi bez kasowania plików, z kopią starej tablicy i przywracaniem,
- **nowe w 0.3:** konwersja dysku z Windows z MBR na GPT (MBR2GPT; potem trzeba przełączyć BIOS na UEFI),
- kolejka operacji z podglądem: nic się nie dzieje przed „Zastosuj”.
- **nowe w 0.3.4:** przełącznik motywu w prawym górnym rogu (jak w systemie, jasny, ciemny).
- **nowe w 0.3.3:** instalator w 14 językach (język systemu, a gdy go nie ma na liście: angielski).

**Te operacje zmieniają dyski. Przed użyciem miej kopię ważnych danych.** Konwersja dysków to nowość: zacznij od dysku, którego danych nie szkoda. Przesuwania partycji jeszcze nie ma.

Instalator nie jest podpisany cyfrowo; sprawdź źródło i ostrzeżenia Windows przed instalacją.

