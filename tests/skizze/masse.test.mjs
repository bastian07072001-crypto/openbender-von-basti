// Tests für das Lesen der geschriebenen Masse und die offenen Längen.
// Aufruf im Repository-Ordner:  node --test tests/skizze/*.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zahlLesen, offeneLaengen, schenkelName } from '../../js/skizze/MassZonen.js';

test('Handschrift zu Zahl: Komma, Einheit, typische Verwechslungen', () => {
    assert.equal(zahlLesen('1250'), 1250);
    assert.equal(zahlLesen('12,5'), 12.5);
    assert.equal(zahlLesen(' 300 mm'), 300);
    assert.equal(zahlLesen('85°'), 85);
    assert.equal(zahlLesen('l2O0'), 1200);   // l → 1, O → 0
    assert.equal(zahlLesen('S0'), 50);
    assert.equal(zahlLesen('abc'), null);
    assert.equal(zahlLesen('12-5'), null);
    assert.equal(zahlLesen(''), null);
});

test('Offene Längen und Schenkelnamen', () => {
    assert.deepEqual(offeneLaengen({ segments: [{}, { massOffen: true }, { massOffen: true }] }), [1, 2]);
    assert.deepEqual(offeneLaengen(null), []);
    assert.equal(schenkelName(0), 'a');
    assert.equal(schenkelName(3), 'd');
});

test('Neues Profil ist leer; frühere Startlinie 0/0–0/50 wird beim Laden entfernt', async () => {
    const { Profile } = await import('../../js/models/Profile.js');
    const p = new Profile();
    assert.equal(p.points.length, 0);
    assert.equal(p.segments.length, 0);
    assert.equal(p.istLeer(), true);
    p.loadData({ points: [{ x: 0, y: 0 }, { x: 0, y: 50 }], segments: [{ type: 'line', startIndex: 0, endIndex: 1 }] });
    assert.equal(p.points.length, 0);
    p.loadData({ points: [{ x: 0, y: 0 }, { x: 0, y: 60 }], segments: [{ type: 'line', startIndex: 0, endIndex: 1 }] });
    assert.equal(p.points.length, 2);
    assert.equal(p.istLeer(), false);
});
