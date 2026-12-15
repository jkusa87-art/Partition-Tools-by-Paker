'use strict';
// Przykładowe dane (tryb demo i testy): dysk 512 GB z systemem i pendrive.
const G = 1024 ** 3, M = 1024 ** 2;
const basic = '{ebd0a0a2-b9e5-4433-87c0-68b6b72699c7}';
let off = M;
const p = (number, size, o) => { const r = { number, offset: off, size, letter: null, volume: null, ...o }; off += size; return r; };
const vol = (fs, label, size, used) => ({ fs, label, size, free: size - used, cluster: 4096, health: 'Healthy' });
module.exports = {
  os: 'Windows 11 (dane przykładowe)',
  disks: [
    { number: 0, model: 'Przykładowy SSD NVMe 512GB', serial: 'DEMO0001', size: 512110190592, style: 'GPT', bus: 'NVMe', health: 'Healthy', boot: true, system: true, sector: 512, physicalSector: 4096,
      partitions: [
        p(1, 100 * M, { gptType: '{c12a7328-f81f-11d2-ba4b-00a0c93ec93b}', system: true, volume: vol('FAT32', '', 96 * M, 32 * M) }),
        p(2, 16 * M, { gptType: '{e3c9e316-0b5c-4db8-817d-f92df00215ae}' }),
        p(3, Math.round(240.4 * G / M) * M, { gptType: basic, letter: 'C', boot: true, volume: vol('NTFS', 'System', Math.round(240.4 * G), Math.round(158.37 * G)) }),
        p(4, 986 * M, { gptType: '{de94bba4-06d1-4d40-a16a-bfd50179d6ac}', hidden: true, volume: vol('NTFS', 'Recovery', 986 * M, 780 * M) }),
        p(5, Math.round(234.74 * G / M) * M, { gptType: basic, letter: 'D', volume: vol('NTFS', 'Nowy', Math.round(234.74 * G), 182 * G) })
      ] },
    { number: 1, model: 'Przykładowy pendrive USB', serial: 'DEMO0002', size: 30765219840, style: 'MBR', bus: 'USB', health: 'Healthy', sector: 512, physicalSector: 512,
      partitions: [{ number: 1, offset: M, size: 30765219840 - M, letter: 'E', mbrType: 12, active: true, volume: vol('FAT32', 'PENDRIVE', 30765219840 - M, 4 * G) }] }
  ]
};
