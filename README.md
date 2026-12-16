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

## Plan
0.4: przesuwanie partycji.

## Rozwój
```
cd desktop && npm install && npm test && npm start
```

## Standard

Program trzyma się [standardu programów Paker](https://jkusa87-art.github.io/STANDARD.md): instalator, ikona i animacja, 14 języków, motyw, pasek banerowy.
