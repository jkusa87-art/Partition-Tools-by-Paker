'use strict';
// Próba na prawdziwym Windows: czy odczyt dysków działa (bez numerów seryjnych w logu).
const { listDisks } = require('../desktop/lib/disks');
listDisks().then((r) => {
  console.log(r.os, r.errors);
  for (const d of r.disks) {
    console.log(`Dysk ${d.number} ${d.style} ${d.bus} ${d.size}`);
    for (const s of d.segments) console.log('  ', s.free ? 'wolne' : s.kind, s.letter || '-', s.size, (s.volume && s.volume.fs) || '-');
  }
  const all = r.disks.flatMap((d) => d.segments);
  if (r.demo || !all.some((s) => s.letter === 'C' && s.volume && s.volume.fs === 'NTFS')) throw new Error('Nie znaleziono partycji C: z systemem plików.');
}).catch((e) => { console.error(e); process.exit(1); });
