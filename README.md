# Partition Tools by Paker – Twoje dyski jak na dłoni

Darmowy program (GPL v3) do partycji w Windows 10/11, bez reklam, konta i telemetrii.

## Co potrafi (0.2)
- mapa dysków i partycji, szczegóły, raport tekstowy,
- tworzenie, usuwanie i formatowanie partycji (NTFS, exFAT, FAT32), litery dysków,
- powiększanie i zmniejszanie partycji NTFS (powiększanie o wolne miejsce zaraz za partycją),
- zainicjowanie pustego dysku (GPT/MBR).

Zmiany trafiają do kolejki z podglądem i są wykonywane dopiero po „Zastosuj”. Partycji systemowych, EFI, MSR i odzyskiwania program nie usuwa ani nie formatuje.
Przed zmianami na partycjach miej kopię ważnych danych.

## Plan
0.3: konwersja MBR/GPT · 0.4: przesuwanie partycji.

## Rozwój
```
cd desktop && npm install && npm test && npm start
```
