// Tests für die Skizzen-Erkennung (krummer Strich → gerade Schenkel, eingerastete Winkel).
// Aufruf im Repository-Ordner:  node --test tests/skizze/*.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skizzeErkennen, biegewinkelEinrasten, richtungEinrasten, strichAnhaengen, schrittePunkte, UMSCHLAG_TURN } from '../../js/skizze/SkizzenErkennung.js';

// Zufall mit festem Startwert, damit die Tests immer gleich laufen
function zufall(seed) {
    let s = seed >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * Handstrich wie mit dem Stift: Schenkel (Länge px, Biegewinkel mit Vorzeichen),
 * dazu Zittern, leicht gebogene Schenkel, verrundete Ecken und ungleichmässige Punktabstände.
 */
function handStrich(start, dir0, schenkel, { zittern = 2, bogen = 4, seed = 1 } = {}) {
    const r = zufall(seed);
    const ecken = schrittePunkte(start, dir0, schenkel.map(([length, turn]) => ({ length, turn: turn || 0 })));
    const out = [];
    for (let i = 0; i + 1 < ecken.length; i++) {
        const a = ecken[i], b = ecken[i + 1];
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
        let t = 0;
        while (t < 1) {
            const bauch = Math.sin(Math.PI * t) * bogen;
            out.push({ x: a.x + (b.x - a.x) * t + nx * bauch + (r() - 0.5) * 2 * zittern, y: a.y + (b.y - a.y) * t + ny * bauch + (r() - 0.5) * 2 * zittern });
            t += (1 + r() * 5) / L;
        }
    }
    out.push(ecken[ecken.length - 1]);
    return out;
}

const biege = (e) => e.steps.slice(1).map(s => s.turn);
const nah = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} statt ${b}`);

test('Einrasten: Vorrang 45/90/135, sonst 5°-Raster, Umschlag ab 155°', () => {
    assert.deepEqual(biegewinkelEinrasten(84), { biege: 90, umschlag: false });
    assert.deepEqual(biegewinkelEinrasten(-51), { biege: 45, umschlag: false });
    assert.deepEqual(biegewinkelEinrasten(126.5), { biege: 135, umschlag: false });
    assert.deepEqual(biegewinkelEinrasten(31), { biege: 30, umschlag: false });
    assert.deepEqual(biegewinkelEinrasten(112), { biege: 110, umschlag: false });
    assert.deepEqual(biegewinkelEinrasten(150), { biege: 150, umschlag: false });
    assert.deepEqual(biegewinkelEinrasten(163), { biege: 180, umschlag: true });
    assert.equal(biegewinkelEinrasten(2), null);
    assert.equal(richtungEinrasten(-87), -90);
    assert.equal(richtungEinrasten(22), 20);
    assert.equal(richtungEinrasten(178), 180);
});

test('Winkel 90° aus krummem Strich', () => {
    const e = skizzeErkennen(handStrich({ x: 100, y: 100 }, -90, [[200], [150, 90]]));
    assert.equal(e.error, undefined);
    assert.equal(e.steps.length, 2);
    assert.equal(e.direction, -90);
    assert.deepEqual(biege(e), [90]);
    nah(e.steps[0].length, 200, 15, 'Schenkel 1');
    nah(e.steps[1].length, 150, 15, 'Schenkel 2');
});

test('Mauerabdeckung: Tropfkante 45°, Schenkel, Deckfläche, Schenkel, Tropfkante', () => {
    // Zeichnung: links unten Tropfkante nach aussen, hoch, quer, runter, Tropfkante
    const schenkel = [[40], [80, -45], [300, -90], [80, -90], [40, -45]];
    for (let seed = 1; seed <= 20; seed++) {
        const e = skizzeErkennen(handStrich({ x: 50, y: 300 }, 135, schenkel, { seed, zittern: 2.5, bogen: 5 }));
        assert.deepEqual(biege(e), [-45, -90, -90, -45], `seed ${seed}`);
        assert.equal(e.direction, 135, `seed ${seed}`);
    }
});

test('Schräge Winkel im 5°-Raster (30°, 110°)', () => {
    for (let seed = 1; seed <= 10; seed++) {
        const e = skizzeErkennen(handStrich({ x: 0, y: 0 }, 0, [[200], [180, 30], [160, -110]], { seed, zittern: 1.5, bogen: 3 }));
        assert.deepEqual(biege(e), [30, -110], `seed ${seed}`);
    }
});

test('Umschlag am Ende: zurückgezogener Strich wird Umschlag, kürzer als der Schenkel', () => {
    const e = skizzeErkennen(handStrich({ x: 0, y: 0 }, 0, [[250], [120, -90], [30, -172]], { seed: 3 }));
    assert.equal(e.steps.length, 3);
    assert.equal(e.steps[2].turn, -UMSCHLAG_TURN);
    assert.deepEqual(e.umschlaege, [2]);
    assert.ok(e.steps[2].length < e.steps[1].length);
});

test('Umschlag am Anfang: erster kurzer Schenkel ist der Umschlag', () => {
    const e = skizzeErkennen(handStrich({ x: 0, y: 0 }, 180, [[30], [250, 175], [100, 90]], { seed: 5 }));
    assert.equal(Math.abs(e.steps[1].turn), UMSCHLAG_TURN);
    assert.ok(e.steps[0].length < e.steps[1].length * 0.7);
    nah(e.steps[1].length, 250, 20, 'langer Schenkel bleibt');
});

test('Gerader, zittriger Strich bleibt ein Schenkel', () => {
    const e = skizzeErkennen(handStrich({ x: 0, y: 0 }, 3, [[300]], { zittern: 3, bogen: 8, seed: 9 }));
    assert.equal(e.steps.length, 1);
    assert.equal(e.direction, 0);
});

test('Kleiner Haken beim Abheben des Stifts wird ignoriert', () => {
    const p = handStrich({ x: 0, y: 0 }, 0, [[200], [150, 90]], { seed: 2 });
    const l = p[p.length - 1];
    p.push({ x: l.x + 3, y: l.y + 4 }, { x: l.x + 5, y: l.y + 6 });
    const e = skizzeErkennen(p);
    assert.equal(e.steps.length, 2);
});

test('Zu kurzer Strich: Meldung', () => {
    assert.ok(skizzeErkennen([{ x: 0, y: 0 }, { x: 5, y: 3 }]).error);
});

test('Striche verbinden: am Ende ansetzen, am Anfang ansetzen, sonst neu', () => {
    const a = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    assert.deepEqual(strichAnhaengen(a, [{ x: 105, y: 5 }, { x: 105, y: 100 }]).punkte.length, 4);
    const vorn = strichAnhaengen(a, [{ x: -5, y: 90 }, { x: 2, y: 3 }]);
    assert.equal(vorn.neu, false);
    assert.deepEqual(vorn.punkte[0], { x: -5, y: 90 });
    assert.equal(strichAnhaengen(a, [{ x: 300, y: 300 }, { x: 400, y: 300 }]).neu, true);
});

test('Kurzer Schenkel innen bleibt (z.B. Kittfalz an der Kappleiste)', () => {
    for (let seed = 1; seed <= 10; seed++) {
        const e = skizzeErkennen(handStrich({ x: 0, y: 0 }, 90, [[30], [35, -90], [220, -45], [30, 135]], { seed, zittern: 1.5, bogen: 3 }));
        assert.deepEqual(biege(e), [-90, -45, 135], `seed ${seed}`);
    }
});

test('Viele Handstriche: Winkel stabil trotz Zittern', () => {
    let fehler = 0;
    for (let seed = 1; seed <= 50; seed++) {
        const e = skizzeErkennen(handStrich({ x: 0, y: 0 }, 0, [[180], [120, 90], [160, 90], [60, -45]], { seed, zittern: 3, bogen: 6 }));
        if (JSON.stringify(biege(e)) !== JSON.stringify([90, 90, -45])) fehler++;
    }
    assert.ok(fehler <= 2, `${fehler} von 50 falsch`);
});

test('Lage: längster Schenkel rastet ein, auch wenn der erste kurz und schief ist', () => {
    const e = skizzeErkennen(handStrich({ x: 0, y: 0 }, 140, [[30], [300, -50]], { seed: 4, zittern: 2 }));
    assert.deepEqual(biege(e), [-45]);
    assert.equal(normDir(e.direction - 45), 90);   // langer Schenkel liegt genau senkrecht
});
const normDir = (w) => ((w % 360) + 540) % 360 - 180;
