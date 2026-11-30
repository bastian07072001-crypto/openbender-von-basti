// Tests für den Rechenkern der Biegefolge.
// Aufruf im Repository-Ordner:  node --test tests/biegefolge/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kette, biegungen, planen, lage, form, reihenfolgeGueltig, anweisungen, schrittSvg, profilSvg, zuschnittSvg } from '../../modules/biegefolge/module.js';

// Profil wie im Editor (Bildschirm, y nach unten) aus Schenkeln: [{ len, bend }],
// bend = Richtungsänderung am Anfang des Schenkels in Grad, + = links herum auf dem Bildschirm
function profil(legs, { dir0 = 0, start = { x: 0, y: 0 }, conical = false, back } = {}) {
    const points = [{ ...start }];
    const segments = [];
    let ang = -dir0;
    legs.forEach((l, i) => {
        if (i > 0) ang -= (l.bend || 0);
        const p = points[points.length - 1];
        points.push({ x: p.x + l.len * Math.cos(ang * Math.PI / 180), y: p.y + l.len * Math.sin(ang * Math.PI / 180) });
        const seg = { type: 'line', startIndex: i, endIndex: i + 1 };
        if (back) seg.backLength = back[i];
        segments.push(seg);
    });
    return { points, segments, conical };
}

const nah = (ist, soll, tol, text) => assert.ok(Math.abs(ist - soll) <= tol, `${text}: ist ${ist}, soll ${soll}`);

test('Winkel 90°: eine Biegung, Bank 90°, Anriss ab A und B, kurzer Schenkel vorne', () => {
    const p = planen(profil([{ len: 100 }, { len: 50, bend: 90 }]));
    assert.equal(p.biegung.liste.length, 1);
    const b = p.biegung.liste[0];
    nah(b.bank, 90, 1e-9, 'Bank');
    nah(b.innen, 90, 1e-9, 'Innen');
    assert.equal(b.abA, 100);
    assert.equal(b.abB, 50);
    assert.equal(p.schritte[0].vorne, 'B');
    assert.equal(p.schritte[0].warnungen.length, 0);
});

test('Bankwinkel = 180° − Innenwinkel (Innen 50° → Bank 130°)', () => {
    const p = planen(profil([{ len: 80 }, { len: 40, bend: 130 }]));
    nah(p.biegung.liste[0].innen, 50, 1e-9, 'Innen');
    nah(p.biegung.liste[0].bank, 130, 1e-9, 'Bank');
    assert.equal(p.biegung.liste[0].ueberMax, false);
    assert.equal(p.biegung.liste[0].umschlag, false);
});

test('Spitzer als die Bank kann: Hinweis nachdrücken', () => {
    const p = planen(profil([{ len: 80 }, { len: 40, bend: 140 }]));
    const b = p.biegung.liste[0];
    assert.equal(b.ueberMax, true);
    assert.ok(p.schritte[0].warnungen.some((w) => w.art === 'winkel'));
    assert.ok(anweisungen(p.schritte[0], null).some((t) => t.includes('nachdrücken')));
    // mit grösserer Bank kein Hinweis
    const q = planen(profil([{ len: 80 }, { len: 40, bend: 140 }]), { maxWinkel: 145 });
    assert.equal(q.biegung.liste[0].ueberMax, false);
});

test('Umschlag: erkannt ab 18° Öffnung, Text vorbiegen und zudrücken', () => {
    for (const bend of [180, 165, 162]) {
        const p = planen(profil([{ len: 100 }, { len: 15, bend }]));
        assert.equal(p.biegung.liste[0].umschlag, true, `bend ${bend}`);
        assert.ok(anweisungen(p.schritte[0], null).some((t) => t === 'Auf 136° vorbiegen, dann zudrücken.'));
    }
    const offen = planen(profil([{ len: 100 }, { len: 15, bend: 160 }]));
    assert.equal(offen.biegung.liste[0].umschlag, false);
});

test('Anrissmasse = Summe der gerundeten Schenkel wie die Abwicklung', () => {
    const legs = [{ len: 12.4 }, { len: 120.6, bend: 90 }, { len: 40.5, bend: -90 }, { len: 10.2, bend: 45 }];
    const p = planen(profil(legs, { dir0: 33.3 }));
    const r = legs.map((l) => Math.round(l.len));
    assert.deepEqual(p.biegung.liste.map((b) => b.abA), [r[0], r[0] + r[1], r[0] + r[1] + r[2]]);
    assert.equal(p.biegung.gesamt, r.reduce((a, b) => a + b, 0));
    p.biegung.liste.forEach((b) => assert.equal(b.abA + b.abB, p.biegung.gesamt));
});

test('Konisch: Anriss vorne und hinten', () => {
    const p = planen(profil([{ len: 100 }, { len: 50, bend: 90 }, { len: 20, bend: 90 }], { conical: true, back: [120, 50, 25] }));
    assert.deepEqual(p.biegung.liste.map((b) => [b.abA, b.abAhinten]), [[100, 120], [150, 170]]);
    assert.equal(p.biegung.gesamtH, 195);
});

test('U-Profil 30/100/30: von aussen nach innen, zweite Biegung ohne Anschlagen', () => {
    const p = planen(profil([{ len: 30 }, { len: 100, bend: 90 }, { len: 30, bend: 90 }]));
    assert.equal(p.schritte.length, 2);
    assert.ok(p.schritte.every((s) => !s.warnungen.some((w) => w.stufe === 'kollision')));
    // erste Biegung: kurzer Schenkel vorne
    const s1 = p.schritte[0];
    assert.equal(s1.vorne, s1.biegung.linie === 1 ? 'A' : 'B');
});

test('Tiefes U (Schenkel länger als Grund) schlägt an die Oberwange, wenn es hochschwenkt', () => {
    const k = kette(profil([{ len: 80 }, { len: 40, bend: 90 }, { len: 80, bend: 90 }]));
    const bl = biegungen(k).liste;
    const w = new Map([[1, 90]]);
    // zweite Biegung, Teil mit dem ersten Schenkel vorne: Grund 40 + Schenkel 80 schwenken nach hinten
    const l = lage(k, bl[1], w, 'A');
    assert.ok(l.warnungen.some((x) => x.art === 'oberwange' && x.stufe === 'kollision'));
    // andersherum: hoher Schenkel steht unter der Oberwange → nur Hinweis
    const m = lage(k, bl[1], w, 'B');
    assert.ok(m.warnungen.some((x) => x.art === 'oberwange-hinten'));
    assert.ok(!m.warnungen.some((x) => x.stufe === 'kollision'));
});

test('Z-Profil: zweite Biegung muss gewendet werden', () => {
    const p = planen(profil([{ len: 30 }, { len: 80, bend: 90 }, { len: 30, bend: -90 }]));
    assert.equal(p.schritte[1].wenden, true);
    assert.notEqual(p.schritte[0].oben, p.schritte[1].oben);
    // U-Profil: nicht wenden
    const u = planen(profil([{ len: 30 }, { len: 80, bend: 90 }, { len: 30, bend: 90 }]));
    assert.equal(u.schritte[1].wenden, false);
});

test('Innenseite der Biegung liegt oben, vorderer Teil schwenkt nach oben', () => {
    for (const bend of [90, -90]) {
        const k = kette(profil([{ len: 100 }, { len: 50, bend }]));
        const b = biegungen(k).liste[0];
        for (const vorne of ['A', 'B']) {
            const l = lage(k, b, new Map(), vorne);
            // vorher flach: alles auf y = 0, vorderer Teil bei x > 0
            l.vorher.forEach((q) => nah(q.y, 0, 1e-9, 'flach'));
            const spitze = vorne === 'B' ? l.nachher[2] : l.nachher[0];
            const laenge = vorne === 'B' ? 50 : 100;
            nah(spitze.x, 0, 1e-9, 'nach 90° senkrecht');
            nah(spitze.y, laenge, 1e-9, 'nach oben');
        }
    }
});

test('Seiten: Sichtseite oben/unten passt zur Biegerichtung', () => {
    // Profil auf dem Bildschirm: nach rechts, dann nach oben (links herum)
    const p = planen(profil([{ len: 100 }, { len: 50, bend: 90 }]));
    const st = p.schritte[0];
    // Innenseite = Seite links der Laufrichtung (y nach oben gerechnet) = 'L'
    assert.equal(st.oben, 'L');
    assert.ok(anweisungen(st, 'L').includes('Sichtseite oben.'));
    assert.ok(anweisungen(st, 'R').includes('Sichtseite unten.'));
});

test('Reihenfolge von Hand und Lage von Hand werden übernommen, ungültige verworfen', () => {
    const pr = profil([{ len: 20 }, { len: 80, bend: 90 }, { len: 80, bend: 90 }, { len: 20, bend: 90 }]);
    const auto = planen(pr);
    const umgekehrt = auto.schritte.map((s) => s.biegung.linie).reverse();
    const p = planen(pr, { reihenfolge: umgekehrt, lage: { [umgekehrt[0]]: 'A' } });
    assert.equal(p.vonHand, true);
    assert.deepEqual(p.schritte.map((s) => s.biegung.linie), umgekehrt);
    assert.equal(p.schritte[0].vorne, 'A');
    assert.equal(p.schritte[0].lageVonHand, true);
    const q = planen(pr, { reihenfolge: [1, 2] });
    assert.equal(q.vonHand, false);
    assert.equal(reihenfolgeGueltig([1, 1, 2], [{ linie: 1 }, { linie: 2 }, { linie: 3 }]), false);
});

test('Traufe mit zwei Umschlägen: Umschläge zuerst', () => {
    const p = planen(profil([{ len: 12 }, { len: 120, bend: 180 }, { len: 40, bend: -90 }, { len: 10, bend: -180 }]));
    const art = p.schritte.map((s) => s.biegung.umschlag);
    assert.deepEqual(art, [true, true, false]);
});

test('Abzweigung, geschlossen, leer: verständliche Meldung', () => {
    assert.equal(planen({ points: [], segments: [] }).fehler, 'leer');
    const ast = { points: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 40 }],
        segments: [{ startIndex: 0, endIndex: 1 }, { startIndex: 1, endIndex: 2 }, { startIndex: 1, endIndex: 3 }] };
    assert.equal(planen(ast).fehler, 'verzweigt');
    const zu = { points: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 40 }],
        segments: [{ startIndex: 0, endIndex: 1 }, { startIndex: 1, endIndex: 2 }, { startIndex: 2, endIndex: 0 }] };
    assert.equal(planen(zu).fehler, 'geschlossen');
});

test('Kante A = Ende mit kleinerem Punkt-Index, auch wenn rückwärts gezeichnet', () => {
    const pr = profil([{ len: 100 }, { len: 50, bend: 90 }]);
    // Segmente umgekehrt eingetragen
    const rueck = { points: pr.points, segments: [{ startIndex: 2, endIndex: 1 }, { startIndex: 1, endIndex: 0 }] };
    assert.deepEqual(kette(rueck).idx, [0, 1, 2]);
});

test('Gerade Stücke ohne Knick sind keine Biegung', () => {
    const p = planen(profil([{ len: 50 }, { len: 50, bend: 0.2 }, { len: 30, bend: 90 }]));
    assert.equal(p.biegung.liste.length, 1);
    assert.equal(p.biegung.liste[0].abA, 100);
});

test('Skizzen werden ohne Fehler erzeugt', () => {
    const p = planen(profil([{ len: 12 }, { len: 120, bend: 180 }, { len: 40, bend: -90 }, { len: 10, bend: -180 }]));
    for (const s of p.schritte) assert.ok(schrittSvg(p, s, 'L').startsWith('<svg'));
    assert.ok(profilSvg(p, 'R').includes('>II<'));
    assert.ok(zuschnittSvg(p).includes('Kante A'));
    assert.ok(!/NaN|Infinity/.test(p.schritte.map((s) => schrittSvg(p, s, 'R')).join('')));
});

test('form: Winkel werden an den richtigen Punkten angewendet', () => {
    const k = kette(profil([{ len: 10 }, { len: 10 }, { len: 10 }]));
    const P = form(k, new Map([[2, 90]]));
    nah(P[3].x, 20, 1e-9, 'x');
    nah(P[3].y, 10, 1e-9, 'y');
});

test('Grösster Biegewinkel aus der Winkel-Einstellung, sonst 136°', async () => {
    const { maxAusEinstellung } = await import('../../modules/biegefolge/module.js');
    assert.equal(maxAusEinstellung({ maxBend: 120 }), 120);
    assert.equal(maxAusEinstellung({ maxBend: 0 }), 136);
    assert.equal(maxAusEinstellung({}), 136);
    assert.equal(maxAusEinstellung(null), 136);
});

test('Hinten nach unten geht nicht; nur kurze Kantung weit hinten hängt über (Bastian 30.11.)', () => {
    // kurze Kantung 15 mm, 350 mm hinter der Biegekante: nur Hinweis
    const k2 = kette(profil([{ len: 15 }, { len: 350, bend: -90 }, { len: 40, bend: 90 }]));
    const b2 = biegungen(k2).liste;
    const l2 = ['A', 'B'].map((v) => lage(k2, b2[1], new Map([[1, b2[0].turn]]), v)).find((x) => x.warnungen.some((y) => y.art === 'tisch'));
    assert.ok(l2, 'eine Lage mit überhängender Kantung');
    assert.equal(l2.warnungen.find((y) => y.art === 'tisch').stufe, 'pruefen');
    // 150 mm nach unten, 100 mm hinter der Biegekante: Kollision
    const k3 = kette(profil([{ len: 150 }, { len: 100, bend: -90 }, { len: 40, bend: 90 }]));
    const b3 = biegungen(k3).liste;
    const l3 = ['A', 'B'].map((v) => lage(k3, b3[1], new Map([[1, b3[0].turn]]), v)).find((x) => x.warnungen.some((y) => y.art === 'tisch'));
    assert.ok(l3);
    assert.equal(l3.warnungen.find((y) => y.art === 'tisch').stufe, 'kollision');
});

test('Vorne: Schenkel nach unten nur innerhalb der 15 mm breiten Biegewange eine Kollision', () => {
    // Kantung 15 mm nach unten am Ende eines 100er Schenkels, der vorne liegt: hängt vor der Wange
    const k = kette(profil([{ len: 200 }, { len: 100, bend: 90 }, { len: 15, bend: -90 }]));
    const bl = biegungen(k).liste;
    const w = new Map([[bl[1].vertex, bl[1].turn]]);
    const l = lage(k, bl[0], w, 'B');
    assert.ok(!l.warnungen.some((x) => x.art === 'wange'));
    // gleiche Kantung nur 10 mm vor der Biegekante: liegt auf der Wange
    const k2 = kette(profil([{ len: 200 }, { len: 10, bend: 90 }, { len: 15, bend: -90 }]));
    const b2 = biegungen(k2).liste;
    const l2 = lage(k2, b2[0], new Map([[b2[1].vertex, b2[1].turn]]), 'B');
    const ww = l2.warnungen.find((x) => x.art === 'wange');
    assert.ok(ww && ww.stufe === 'kollision');
});
