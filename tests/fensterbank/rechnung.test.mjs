// Prüft den Zuschnitt der Fensterbank gegen Handrechnung und ob er gefaltet aufgeht.
// Aufruf: node --test tests/fensterbank/rechnung.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rechne, flaeche, zerrung, FensterbankFehler } from '../../modules/fensterbank/module.js';

const EIN = { licht: 1000, tiefe: 240 };
const ALLE = [];
for (const ausfuehrung of ['falzen', 'loeten']) for (const vorne of ['lappen', 'offen'])
    for (const m of [{}, { putz: 0 }, { rueck: 0 }, { hinten: 40 }, { hinten: 12, seite: 25 }, { lappen: 20 }, { lappen: 55, ueberstand: 60 }, { ueberstand: 0 }, { luft: 0, seite: '17,5' }, { loetlappen: 0 }, { loetlappen: 45 }])
        ALLE.push({ ...EIN, ausfuehrung, vorne, ...m });

const nah = (a, b, text) => assert.ok(Math.abs(a - b) < 1e-6, `${text}: ${a} statt ${b}`);

test('Handrechnung gefalzt mit Lappen', () => {
    const r = rechne({ ...EIN, ausfuehrung: 'falzen', vorne: 'lappen' });
    // Breite 1000 − 4 = 996, je Seite 20 + 10 = 30 → 1056; Tiefe 20 + 240 + 25 + 10 = 295
    assert.deepEqual([r.B, r.W, r.H], [996, 1056, 295]);
    // linke Kontur von hinten nach vorne, von Hand abgetragen
    const links = r.kontur.filter((p) => p[0] < 500).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    assert.deepEqual(links, [[10, 0], [0, 20], [10, 20], [0, 210], [10, 220], [0, 240], [10, 240], [0, 285], [30, 285], [40, 295]]);
    assert.deepEqual(r.anreissen.vonLinks.map((a) => a.mass), [10, 30, 1026, 1046]);
    assert.deepEqual(r.anreissen.vonHinten.map((a) => a.mass), [20, 260, 285]);
    const f = r.falten.filter((l) => l.seite === 'L');
    assert.deepEqual(f.map((l) => [l.a, l.b]), [[[30, 20], [10, 0]], [[30, 260], [10, 240]]]);
});

test('Handrechnung gelötet und offen: Fläche = Rechteck minus Ausklinkungen', () => {
    const r = rechne({ ...EIN, ausfuehrung: 'loeten', vorne: 'offen' });
    assert.deepEqual([r.W, r.H], [1056, 295]);
    // je Seite: hinten 20 × 20 neben dem Lötlappen, vorne 30 × 35, Putzkante 40 × 10 und 45°, Rückkantung 45°
    const weg = 20 * 20 + 30 * 35 + 40 * 10 + 50 + 50;
    nah(flaeche(r.kontur), 1056 * 295 - 2 * weg, 'Fläche');
    assert.equal(r.falten.length, 0);
});

test('Alle Ausführungen gehen gefaltet auf und sind spiegelgleich', () => {
    for (const e of ALLE) {
        const r = rechne(e), wo = JSON.stringify(e);
        for (const p of r.proben) assert.ok(p.ok, `${p.name} bei ${wo}`);
        const xs = r.kontur.map((p) => p[0]), ys = r.kontur.map((p) => p[1]);
        nah(Math.min(...xs), 0, wo); nah(Math.max(...xs), r.W, wo); nah(Math.min(...ys), 0, wo); nah(Math.max(...ys), r.H, wo);
        for (const [x, y] of r.kontur) assert.ok(r.kontur.some((q) => Math.abs(q[0] - (r.W - x)) < 1e-6 && Math.abs(q[1] - y) < 1e-6), `Spiegel ${wo}`);
    }
});

test('Kein Schnitt liegt auf einer Falte oder Biegelinie', () => {
    const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    for (const e of ALLE) {
        const r = rechne(e);
        const schnitt = [...r.kontur.map((a, i) => [a, r.kontur[(i + 1) % r.kontur.length]]), ...r.schnitte.map((l) => [l.a, l.b])];
        for (const l of [...r.falten, ...r.biegen]) {
            const m = [(l.a[0] + l.b[0]) / 2, (l.a[1] + l.b[1]) / 2];
            for (const [a, b] of schnitt) {
                const auf = Math.abs(cross(a, b, m)) < 1e-6 && (m[0] - a[0]) * (m[0] - b[0]) + (m[1] - a[1]) * (m[1] - b[1]) < 1e-9;
                assert.ok(!auf, `${l.name} liegt auf einem Schnitt: ${JSON.stringify(e)}`);
            }
        }
    }
});

test('Richtung hoch/runter passt zur gefalteten Form', () => {
    // Nachbarteil um 5 % aufgeklappt gedacht: Es muss auf der Sichtseite (hoch) oder der Rückseite (runter) liegen.
    const kreuz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const minus = (a, b) => a.map((v, i) => v - b[i]);
    for (const e of ALLE) {
        const r = rechne(e);
        for (const l of [...r.biegen, ...r.falten]) {
            const [A, B] = l.teile.map((n) => r.teile.find((t) => t.name === n && (t.seite === '' || t.seite === l.seite)));
            // Sichtseite von A im Raum: flach zeigt sie zum Betrachter (x nach rechts, y nach unten)
            const o = A.karte([0, 0]), n = kreuz(minus(A.karte([1, 0]), o), minus(A.karte([0, 1]), o));
            const mitte = B.pts.reduce((t, p) => [t[0] + p[0] / B.pts.length, t[1] + p[1] / B.pts.length], [0, 0]);
            const lage = minus(B.karte(mitte), B.karte(l.a)).reduce((t, v, i) => t + v * n[i], 0);
            if (Math.abs(lage) < 1e-9) continue;       // ganz umgelegt (180°), Richtung hier nicht erkennbar
            assert.equal(lage > 0 ? 'hoch' : 'runter', l.richtung, `${l.name} ${JSON.stringify(e)}`);
        }
    }
});

test('Falsche Eingaben werden erklärt', () => {
    const faelle = [[{ licht: '' }, 'licht'], [{ tiefe: 'abc' }, 'tiefe'], [{ lappen: 15 }, 'lappen'], [{ licht: 30 }, 'licht'], [{ tiefe: 25 }, 'tiefe'], [{ ueberstand: 235 }, 'ueberstand'], [{ seite: -5 }, 'seite']];
    for (const [m, feld] of faelle) assert.throws(() => rechne({ ...EIN, ...m }), (f) => f instanceof FensterbankFehler && f.feld === feld, JSON.stringify(m));
    assert.equal(rechne({ ...EIN, ueberstand: 20 }).warnungen.length, 1);
});

test('Zerrung bleibt in der Reihenfolge und füllt die Länge', () => {
    const z = zerrung([0, 10, 30, 1026, 1046, 1056], 200, 8);
    nah(z(0), 0, 'Anfang'); assert.ok(Math.abs(z(1056) - 200) < 0.01);
    assert.ok(z(10) >= 8 - 1e-9 && z(30) - z(10) >= 8 - 1e-9 && z(500) < z(501));
});
