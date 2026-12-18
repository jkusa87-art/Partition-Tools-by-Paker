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

Instalator nie jest podpisany: jeśli SmartScreen go zatrzyma, wybierz „Więcej informacji” → „Uruchom mimo to”.
