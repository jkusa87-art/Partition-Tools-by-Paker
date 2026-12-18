# Partition Tools by Paker – Twoje dyski jak na dłoni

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

## Plan
0.4: przesuwanie partycji.

## Rozwój
```
cd desktop && npm install && npm test && npm start
```

## Standard

Program trzyma się [standardu programów Paker](https://jkusa87-art.github.io/STANDARD.md): instalator, ikona i animacja, 14 języków, motyw, pasek banerowy.
