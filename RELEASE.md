- tworzenie, usuwanie i formatowanie partycji (NTFS, exFAT, FAT32),
- litery dysków,
- powiększanie i zmniejszanie partycji NTFS,
- zainicjowanie pustego dysku (GPT/MBR),
- **nowe w 0.3:** konwersja MBR ↔ GPT dysku z danymi bez kasowania plików, z kopią starej tablicy i przywracaniem,
- **nowe w 0.3:** konwersja dysku z Windows z MBR na GPT (MBR2GPT; potem trzeba przełączyć BIOS na UEFI),
- kolejka operacji z podglądem: nic się nie dzieje przed „Zastosuj”.

**Te operacje zmieniają dyski. Przed użyciem miej kopię ważnych danych.** Konwersja dysków to nowość: zacznij od dysku, którego danych nie szkoda. Przesuwania partycji jeszcze nie ma.

Instalator nie jest podpisany: jeśli SmartScreen go zatrzyma, wybierz „Więcej informacji” → „Uruchom mimo to”.
