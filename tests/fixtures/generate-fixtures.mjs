import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Generates strictly SYNTHETIC fixtures exclusively for automated tests.
 * Never used inside the Study 4 application UI as factory data.
 */
const validCsv = [
  'Date;Ligne;Numero OF;Reference;Designation;Qte Jour;Qte Totale;Sequence;Equipe;Client_Extra',
  '2026-12-28;SYNTH-L1;SYNTH-OF-101;009451;Veste Synthetique Test;120;480;1;matin;TEST-CUST-A',
  '2026-12-28;SYNTH-L2;SYNTH-OF-102;SYNTH-R02;Pantalon Synthetique Test;80;160;1;matin;TEST-CUST-B',
  '2026-12-29;SYNTH-L1;SYNTH-OF-101;009451;Veste Synthetique Test;140;480;1;matin;TEST-CUST-A',
].join('\n');

const revisedCsv = [
  'Date;Ligne;Numero OF;Reference;Designation;Qte Jour;Qte Totale;Sequence;Equipe;Client_Extra',
  '2026-12-28;SYNTH-L1;SYNTH-OF-101;009451;Veste Synthetique Test;150;480;1;matin;TEST-CUST-A',
  '2026-12-29;SYNTH-L1;SYNTH-OF-101;009451;Veste Synthetique Test;140;480;1;matin;TEST-CUST-A',
  '2026-12-29;SYNTH-L3;SYNTH-OF-103;SYNTH-R03;Gilet Synthetique Test;60;60;1;apres-midi;TEST-CUST-C',
].join('\n');

const errorsCsv = [
  'Date;Ligne;Numero OF;Reference;Designation;Qte Jour;Qte Totale;Sequence;Equipe',
  '04/05/2026;SYNTH-L1;SYNTH-OF-201;1.23E+08;Bad Sci Ref;50;40;1;matin',
  '2026-13-40;SYNTH-L1;;SYNTH-R02;Bad Date And Missing OF;-5;100;1;matin',
  '2026-12-28;SYNTH-L1;SYNTH-OF-202;SYNTH-R03;Exact Dupe;30;100;1;matin',
  '2026-12-28;SYNTH-L1;SYNTH-OF-202;SYNTH-R03;Exact Dupe;30;100;1;matin',
  '2026-12-28;SYNTH-L1;SYNTH-OF-203;SYNTH-R04;Huge Qty;150000;200000;2;matin',
  '2026-12-28;SYNTH-L2;SYNTH-OF-203;SYNTH-R99;Conflicting Ref;10;200000;2;matin',
].join('\n');

fs.writeFileSync(path.join(__dirname, 'synthetic-valid-semicolon.csv'), `\uFEFF${validCsv}`, 'utf8');
fs.writeFileSync(path.join(__dirname, 'synthetic-revised-schedule.csv'), `\uFEFF${revisedCsv}`, 'utf8');
fs.writeFileSync(path.join(__dirname, 'synthetic-errors-and-dupes.csv'), errorsCsv, 'utf8');

// Build multi-sheet synthetic Excel file with a banner row and an Excel serial date
const wb = XLSX.utils.book_new();
const bannerRows = [
  ['SYNTHETIC TEST SCHEDULE — NOT REAL FACTORY DATA'],
  [],
  ['Date', 'Chaine', 'OF', 'Ref Produit', 'Designation', 'Quantite Jour', 'Quantite Totale', 'Seq', 'Shift'],
  [46384, 'CH-SYNTH-A', 'SYNTH-OF-301', 'REF-301', 'Test Garment Excel', 90, 270, 1, 'matin'], // 46384 = 2026-12-28
  [46385, 'CH-SYNTH-B', 'SYNTH-OF-302', 'REF-302', 'Test Garment Two', 45, null, 2, null],
];
const wsMain = XLSX.utils.aoa_to_sheet(bannerRows);
XLSX.utils.book_append_sheet(wb, wsMain, 'Planning_Test');
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Notes'], ['Secondary sheet']]), 'Notes');
XLSX.writeFile(wb, path.join(__dirname, 'synthetic-schedule.xlsx'));

console.log('Generated synthetic test fixtures in tests/fixtures/.');
