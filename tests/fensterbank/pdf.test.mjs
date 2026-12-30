// Prüft, dass im PDF die gerechneten Masse stehen und die Ecken wirklich 1:1 gezeichnet sind.
// Braucht jsPDF 2.5.1: npm install --no-save jspdf@2.5.1
// Aufruf: node --test tests/fensterbank/pdf.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { rechne, fmt, pdfFensterbank, pdfDateiname, zeichneEcke } from '../../modules/fensterbank/module.js';

let JsPDF = null;
try { JsPDF = createRequire(import.meta.url)('jspdf').jsPDF; } catch (e) { /* unten übersprungen */ }
const ohne = JsPDF ? false : 'jsPDF fehlt: npm install --no-save jspdf@2.5.1';
const KOPF = { projectName: 'Prüfprojekt', bank: 'Bad OG', materialType: 'Aluminium', materialThickness: 0.7 };
const FAELLE = [{}, { ausfuehrung: 'loeten' }, { vorne: 'offen' }, { ausfuehrung: 'loeten', vorne: 'offen', putz: 0, rueck: 0 }, { licht: 1482.5, tiefe: '312,5', seite: 25, lappen: 40 }];

const inhalt = (doc) => doc.output();
const texte = (doc) => [...inhalt(doc).matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)].map((m) => m[1].replace(/\\([()\\])/g, '$1'));

for (const m of FAELLE) test(`PDF enthält alle Masse: ${JSON.stringify(m)}`, { skip: ohne }, () => {
    const r = rechne({ licht: 1000, tiefe: 240, ...m });
    const doc = pdfFensterbank(JsPDF, r, KOPF, { beispiel: true });
    const t = texte(doc);
    assert.equal(doc.internal.getNumberOfPages(), 3);
    assert.ok(t.includes(`1 Stück, Zuschnitt ${fmt(r.W)} × ${fmt(r.H)} mm`), 'Zuschnitt');
    for (const a of [...r.anreissen.vonLinks, ...r.anreissen.vonHinten]) assert.ok(t.includes(fmt(a.mass)) && t.includes(a.namen.join(', ')), `Anreissmass ${a.mass}`);
    assert.ok(t.some((x) => x.startsWith('Achtung: Kantungen')), 'Hinweis Beispielwerte');
    assert.ok(!t.some((x) => x.includes('?')), 'Zeichen, das die Schrift nicht kennt');
    assert.ok(!texte(pdfFensterbank(JsPDF, r, KOPF, {})).some((x) => x.startsWith('Achtung')), 'kein Hinweis bei eigenen Massen');
});

test('Ecken 1:1: Abstände in der Zeichnung = Masse im Blech', () => {
    const r = rechne({ licht: 1000, tiefe: 240 });
    for (const welche of ['hinten', 'vorne']) {
        const rot = [];
        const st = { breite: () => 1, text() {}, vieleck() {}, linie: (a, b, c, d, o) => { if (o && o.b === 0.6) rot.push(Math.hypot(a - c, b - d)); } };
        zeichneEcke(st, r, welche, 30, 50, 1);
        assert.equal(rot.length, 1);
        assert.ok(Math.abs(rot[0] - 20 * Math.SQRT2) < 1e-9, `Falte ${welche}: ${rot[0]}`);
    }
});

test('Dateiname ohne verbotene Zeichen', () => {
    assert.equal(pdfDateiname({ projectNumber: 'A/1', bank: 'Bad OG' }, new Date(2026, 11, 30, 23, 5)), 'A_1_Bad-OG_Ausklinkplan_2026-12-30_2305.pdf');
});
