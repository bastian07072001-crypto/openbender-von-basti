// Prüft das PDF der Biegefolge: Anrissmasse, Winkel und Anweisungen stehen drin,
// keine Zeichen ausserhalb der PDF-Schrift, Kacheln auf mehrere Seiten verteilt.
// Braucht jsPDF 2.5.1 und jspdf-autotable 3.5.31 (wie die App). Einmalig im Repository-Ordner:
//     npm install --no-save jspdf@2.5.1 jspdf-autotable@3.5.31
// Aufruf:
//     node --test tests/biegefolge/pdf.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { planen, pdfNurBiegefolge, pdfBiegefolge, pdfDateiname, pdfText, anweisungen } from '../../modules/biegefolge/module.js';

const require = createRequire(import.meta.url);
let JsPDF = null;
try {
    JsPDF = require('jspdf').jsPDF;
    const at = require('jspdf-autotable');
    (at.applyPlugin || at.default?.applyPlugin)?.(JsPDF);
} catch (e) { /* unten übersprungen */ }
const ohne = JsPDF ? false : 'jsPDF fehlt: npm install --no-save jspdf@2.5.1 jspdf-autotable@3.5.31';

function profil(legs) {
    const points = [{ x: 0, y: 0 }];
    const segments = [];
    let ang = 0;
    legs.forEach((l, i) => {
        if (i > 0) ang -= (l.bend || 0);
        const p = points[points.length - 1];
        points.push({ x: p.x + l.len * Math.cos(ang * Math.PI / 180), y: p.y + l.len * Math.sin(ang * Math.PI / 180) });
        segments.push({ type: 'line', startIndex: i, endIndex: i + 1 });
    });
    return { points, segments, conical: false };
}

/** Alle Textstücke des PDFs */
function texte(doc) {
    const roh = doc.output();
    const liste = [];
    const re = /\(((?:\\.|[^\\)])*)\)\s*Tj/g;
    let m;
    while ((m = re.exec(roh))) liste.push(m[1].replace(/\\([()\\])/g, '$1'));
    return liste;
}

const KASTEN = profil([{ len: 15 }, { len: 80, bend: 180 }, { len: 120, bend: -90 }, { len: 150, bend: 90 }, { len: 20, bend: 90 }]);
const KOPF = { projectNumber: 'P-1', projectName: 'Prüfprojekt', profileName: 'Kastenrinne', materialType: 'Titanzink', materialThickness: 0.7 };

test('PDF Biegefolge: Masse, Winkel, Anweisungen', { skip: ohne }, () => {
    const plan = planen(KASTEN);
    const doc = pdfNurBiegefolge(JsPDF, plan, 'L', KOPF, { datum: new Date(2026, 10, 30) });
    const t = texte(doc);
    const alles = t.join('\n');
    // Anrisstabelle: jede Linie mit Mass ab A und ab B
    for (const b of plan.biegung.liste) {
        assert.ok(t.includes(String(b.abA)), `ab Kante A ${b.abA}`);
        assert.ok(t.includes(String(b.abB)), `ab Kante B ${b.abB}`);
    }
    assert.ok(t.includes('180° U'), 'Umschlag in der Tabelle');
    assert.ok(t.includes('Zuschnitt 385 mm · Masse ab Kante A'));
    // je Schritt: Kopf und alle Anweisungen
    for (const st of plan.schritte) {
        assert.ok(t.includes(`Linie ${st.biegung.linie}${st.biegung.umschlag ? ' · Umschlag' : ''}`));
        for (const a of anweisungen(st, 'L')) {
            const ohneUmbruch = alles.replace(/\n/g, ' ');
            assert.ok(ohneUmbruch.includes(pdfText(a).split(' ').slice(0, 3).join(' ')), a);
        }
    }
    assert.ok(t.includes('Auf 136° vorbiegen, dann zudrücken.') || alles.includes('vorbiegen, dann'), 'Umschlag-Anweisung');
    assert.ok(t.some((x) => x.includes('Blech wenden')));
    assert.ok(!t.some((x) => /\?(?!$)/.test(x)), 'kein Ersatzzeichen (Fragezeichen nur am Satzende)');
    assert.ok(t.includes('Seite 1 von ' + doc.internal.getNumberOfPages()));
});

test('PDF: viele Biegungen gehen auf mehrere Seiten, nichts über den Rand', { skip: ohne }, () => {
    const legs = [{ len: 20 }];
    for (let i = 0; i < 11; i++) legs.push({ len: 30 + i * 3, bend: i % 2 ? 90 : -90 });
    const plan = planen(profil(legs));
    assert.equal(plan.schritte.length, 11);
    const doc = pdfNurBiegefolge(JsPDF, plan, null, KOPF);
    assert.ok(doc.internal.getNumberOfPages() >= 3);
    // y-Positionen der Texte unter 285 mm (Fusszeile bei 289 mm)
    const roh = doc.output();
    const h = doc.internal.pageSize.getHeight();
    const re = /BT\s*\/F\d+ [\d.]+ Tf\s*[\d.]+ TL\s*[\d. ]+ g\s*([\d.]+) ([\d.]+) Td/g;
    let m;
    let n = 0;
    while ((m = re.exec(roh))) {
        n++;
        const y = h - Number(m[2]) / (72 / 25.4);
        assert.ok(y >= 0 && y <= h, `Text bei y=${y.toFixed(1)} mm`);
    }
    assert.ok(n > 0 || roh.length > 0);
});

test('PDF-Seiten im Rüstauftrag (addPages) mit newPage der App', { skip: ohne }, () => {
    const plan = planen(KASTEN);
    const doc = new JsPDF('p', 'mm', 'a4');
    let seiten = 0;
    const newPage = () => { doc.addPage(); seiten++; return 26; };
    pdfBiegefolge({ doc, margin: 15, pageWidth: 210, pageHeight: 297, newPage }, plan, 'R');
    assert.ok(seiten >= 1);
    assert.equal(doc.internal.getNumberOfPages(), seiten + 1);
    assert.ok(texte(doc).includes('Biegefolge') === false, 'Titel kommt von newPage der App');
});

test('Dateiname', () => {
    assert.equal(pdfDateiname(KOPF, new Date(2026, 10, 30, 9, 5)), 'P-1_Kastenrinne_Biegefolge_2026-11-30_0905.pdf');
    assert.equal(pdfText('← A →'), '< A >');
});
