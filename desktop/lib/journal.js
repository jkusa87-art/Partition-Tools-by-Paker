'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

// Jeden trwały, dopisywany plik JSONL. Zapis i fsync przed rozpoczęciem
// operacji; brak potwierdzenia po wpisie before oznacza stan niepewny.
function createJournal(filename) {
  return async (entry) => {
    const file = filename();
    await fs.mkdir(path.dirname(file), { recursive: true });
    const handle = await fs.open(file, 'a', 0o600);
    try {
      await handle.writeFile(JSON.stringify({ date: new Date().toISOString(), ...entry }) + '\n', 'utf8');
      await handle.sync();
    } finally { await handle.close(); }
  };
}
module.exports = { createJournal };
