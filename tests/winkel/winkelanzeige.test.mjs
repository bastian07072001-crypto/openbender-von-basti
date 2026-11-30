// Tests für die Winkelanzeige (Biegewinkel wie an der Abkantbank / Innenwinkel).
// Aufruf im Repository-Ordner:  node --test tests/winkel/*.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DimensionLayout } from '../../js/utils/DimensionLayout.js';
import { AngleMode } from '../../js/utils/AngleMode.js';

// Profil wie im Beispiel von Bastian: 50 / 39 / 27 / 17 mm rechtwinklig,
// dann 13 mm mit 39° Innenwinkel (= 141° Biegewinkel) an Punkt 4.
const rad = (d) => d * Math.PI / 180;
const P4 = { x: 56, y: -27 };
const points = [
    { x: 0, y: -50 }, { x: 0, y: 0 }, { x: 39, y: 0 }, { x: 39, y: -27 }, P4,
    { x: P4.x - 13 * Math.cos(rad(39)), y: P4.y + 13 * Math.sin(rad(39)) }
];
const segments = [0, 1, 2, 3, 4].map(i => ({ startIndex: i, endIndex: i + 1, type: 'line' }));

const opts = (extra) => ({
    textHeight: 3, measure: (t) => t.length * 1.8, decorate: (t) => t,
    dimOffset: 5, offsetStep: 8, maxOffsetSteps: 3, extGap: 1.2, extOverhang: 1.5,
    arrowSize: 2, textGap: 1, arcRadius: (minLen) => Math.max(2.5, Math.min(7, minLen * 0.3)),
    squareSize: 3, pointRadius: 1, foldOffset: 2.5, ...extra
});

const angleAt = (layout, vertexIndex) => layout.angles.find(a => a.vertexIndex === vertexIndex);
const textAt = (layout, vertexIndex) => layout.labels.find(l => l.type === 'angle' && l.vertexIndex === vertexIndex).text;
const lengths = (layout) => layout.labels.filter(l => l.type === 'length').map(l => l.text).sort();

test('Biegewinkel = 180° − Innenwinkel, Hinweis über 130°', () => {
    const layout = DimensionLayout.compute(points, segments, opts({ angleMode: 'biege', maxBend: 130 }));
    assert.equal(textAt(layout, 4), '141°');
    assert.equal(angleAt(layout, 4).warn, true);
    assert.ok(angleAt(layout, 4).ext, 'Hilfslinie für die Verlängerung des Schenkels fehlt');
    // rechte Winkel bleiben Quadrat ohne Zahl und ohne Hinweis
    [1, 2, 3].forEach(i => {
        assert.ok(angleAt(layout, i).square);
        assert.equal(angleAt(layout, i).warn, false);
    });
});

test('Bogen des Biegewinkels liegt aussen (zwischen Verlängerung und Schenkel)', () => {
    const layout = DimensionLayout.compute(points, segments, opts({ angleMode: 'biege', maxBend: 130 }));
    const { arc, ext } = angleAt(layout, 4);
    const dirOf = (p) => { const l = Math.hypot(p.x - P4.x, p.y - P4.y); return { x: (p.x - P4.x) / l, y: (p.y - P4.y) / l }; };
    const extDir = dirOf(ext[1]);
    const legs = [dirOf(points[3]), dirOf(points[5])];
    // Hilfslinie zeigt genau entgegen einem der beiden Schenkel
    assert.ok(legs.some(u => Math.abs(u.x * extDir.x + u.y * extDir.y + 1) < 1e-9));
    // Bogen überstreicht 141°
    const a = dirOf(arc[0]), b = dirOf(arc[arc.length - 1]);
    const sweep = Math.acos(a.x * b.x + a.y * b.y) * 180 / Math.PI;
    assert.ok(Math.abs(sweep - 141) < 1e-6, `Bogen ${sweep}°`);
});

test('Innenwinkel-Anzeige wie bisher, Hinweis gilt trotzdem', () => {
    const layout = DimensionLayout.compute(points, segments, opts({ angleMode: 'innen', maxBend: 130 }));
    assert.equal(textAt(layout, 4), '39°');
    assert.equal(angleAt(layout, 4).warn, true);
    assert.equal(angleAt(layout, 4).ext, null);
});

test('Hinweis abschaltbar bzw. erst über eingestelltem Maximum', () => {
    assert.equal(angleAt(DimensionLayout.compute(points, segments, opts({ angleMode: 'biege', maxBend: 0 })), 4).warn, false);
    assert.equal(angleAt(DimensionLayout.compute(points, segments, opts({ angleMode: 'biege', maxBend: 141 })), 4).warn, false);
    assert.equal(angleAt(DimensionLayout.compute(points, segments, opts({ angleMode: 'biege', maxBend: 140 })), 4).warn, true);
});

test('Längenmasse bleiben gleich, egal welche Winkelanzeige', () => {
    const biege = DimensionLayout.compute(points, segments, opts({ angleMode: 'biege' }));
    const innen = DimensionLayout.compute(points, segments, opts({ angleMode: 'innen' }));
    assert.deepEqual(lengths(biege), lengths(innen));
    assert.deepEqual(lengths(biege), ['13 mm', '17 mm', '27 mm', '39 mm', '50 mm']);
});

test('AngleMode: Umrechnung Anzeige ↔ Innenwinkel', () => {
    AngleMode.set({ mode: 'biege', maxBend: 130 });
    assert.equal(AngleMode.display(39), 141);
    assert.equal(AngleMode.toInner(141), 39);
    assert.equal(AngleMode.toInner(90), 90);
    assert.equal(AngleMode.overMax(39), true);
    assert.equal(AngleMode.overMax(50), false);
    AngleMode.set({ mode: 'innen' });
    assert.equal(AngleMode.display(39), 39);
    assert.equal(AngleMode.toInner(39), 39);
    AngleMode.set({ maxBend: 500 }); // ungültig → Vorgabe
    assert.equal(AngleMode.get().maxBend, 136);
});
