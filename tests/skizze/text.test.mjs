// Tests für „📋 Skizze einfügen“: Antwort der Claude-App → Profile.
// Aufruf im Repository-Ordner:  node --test tests/skizze/*.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { skizzeAusText, jsonFinden, laengeInMeter, blechUmrechnen } from '../../js/skizze/SkizzenText.js';
import { buildProfile } from '../../js/modules/ModuleData.js';
import { Profile } from '../../js/models/Profile.js';

const beispiel = readFileSync(new URL('./beispiel-foto-30-11.json', import.meta.url), 'utf8');

test('Foto vom 30.11.: drei Bleche mit den geschriebenen Längen', () => {
    const r = skizzeAusText(beispiel);
    assert.equal(r.fehler, undefined);
    assert.equal(r.bleche.length, 3);
    assert.deepEqual(r.bleche[0].steps.map(s => s.length), [15, 40, 300, 40, 15]);
    assert.deepEqual(r.bleche[0].steps.slice(1).map(s => s.turn), [-135, -90, -90, -135]);
    assert.deepEqual(r.bleche[1].steps.map(s => s.length), [9, 12, 26, 250, 25, 9]);
    assert.deepEqual(r.bleche[1].steps.slice(1).map(s => s.turn), [-90, -90, 90, 90, 90]);
    assert.deepEqual(r.bleche[2].umschlaege, [1]);
    assert.equal(r.bleche[2].steps[1].turn, 179);
    r.bleche.forEach(b => assert.deepEqual(b.offen, []));
});

test('Abwicklung = Summe der geschriebenen Längen (Masse kommen unverändert ins Profil)', () => {
    const r = skizzeAusText(beispiel);
    const summen = r.bleche.map(b => {
        const p = new Profile();
        p.loadData(buildProfile(b.steps, { direction: b.direction }));
        return p.getUnfoldLengths().front;
    });
    assert.deepEqual(summen, [410, 331, 165]);
});

test('Lage: der längste Schenkel liegt wie auf dem Papier', () => {
    const b = skizzeAusText(beispiel).bleche[0];
    // 300er waagrecht nach rechts
    const d = b.direction + b.steps[1].turn + b.steps[2].turn;
    assert.equal(((d % 360) + 360) % 360, 0);
});

test('Block finden: ganze Antwort, Codeblock, typografische Anführungszeichen', () => {
    const roh = '{"openbender_skizze":1,"bleche":[{"schenkel":[{"laenge":50,"richtung":0}]}]}';
    assert.ok(Array.isArray(jsonFinden(roh).bleche));
    assert.ok(Array.isArray(jsonFinden('Hier:\n```json\n' + roh + '\n```\nFertig.').bleche));
    assert.ok(Array.isArray(jsonFinden('Text davor ' + roh + ' danach').bleche));
    assert.ok(Array.isArray(jsonFinden(roh.replace(/"/g, '“')).bleche));
    assert.ok(jsonFinden('').fehler);
    assert.ok(jsonFinden('Hallo').fehler);
});

test('Offene Längen: null oder unsicher → orange mit Platzhalter', () => {
    const b = blechUmrechnen({ schenkel: [
        { laenge: 40, richtung: 90 },
        { laenge: null, laenge_geschaetzt: 120, richtung: 0, winkel_geschaetzt: 90 },
        { laenge: '25', sicher: false, richtung: 270, winkel_geschaetzt: 90 },
        { richtung: 270 }
    ] });
    assert.deepEqual(b.offen, [1, 2, 3]);
    assert.deepEqual(b.steps.map(s => s.length), [40, 120, 25, 20]);
    assert.equal(b.name, 'Skizze 1');
});

test('Winkel zwischen den Schenkeln → Biegewinkel: geschrieben genau, geschätzt eingerastet', () => {
    const b = blechUmrechnen({ schenkel: [
        { laenge: 100, richtung: 0 },
        { laenge: 50, richtung: 80, winkel: 93 },           // 93° zwischen den Schenkeln → Biegewinkel 87°, links herum
        { laenge: 50, richtung: 0, winkel_geschaetzt: 88 }, // geschätzt → Biegewinkel 92 → 90, rechts herum
        { laenge: 30, richtung: 225, winkel: 45 },          // spitz 45° → Biegewinkel 135°
        { laenge: 30, richtung: 300 }                       // nur Richtungen: 75°
    ] });
    assert.deepEqual(b.steps.slice(1).map(s => s.turn), [87, -90, -135, 75]);
});

test('Umschlag: Seite nach dem Papier', () => {
    const links = blechUmrechnen({ schenkel: [{ laenge: 100, richtung: 0 }, { laenge: 15, richtung: 180, umschlag: true, umschlag_seite: 'oben' }] });
    const rechts = blechUmrechnen({ schenkel: [{ laenge: 100, richtung: 0 }, { laenge: 15, richtung: 180, umschlag: true, umschlag_seite: 'unten' }] });
    assert.equal(links.steps[1].turn, 179);
    assert.equal(rechts.steps[1].turn, -179);
    assert.deepEqual(links.umschlaege, [1]);
    // geschriebene 0° zwischen den Schenkeln sind auch ein Umschlag
    assert.deepEqual(blechUmrechnen({ schenkel: [{ laenge: 100, richtung: 0 }, { laenge: 15, richtung: 175, winkel: 0 }] }).umschlaege, [1]);
});

test('Stückliste in Meter', () => {
    assert.equal(laengeInMeter(2, 'm'), 2);
    assert.equal(laengeInMeter('2,5', 'm'), 2.5);
    assert.equal(laengeInMeter(250, 'cm'), 2.5);
    assert.equal(laengeInMeter(1500, 'mm'), 1.5);
    assert.equal(laengeInMeter(3, ''), 3);
    assert.equal(laengeInMeter(2500, undefined), 2.5);
    const b = blechUmrechnen({ schenkel: [{ laenge: 50, richtung: 0 }], stueckliste: [{ anzahl: 3, laenge: 2, einheit: 'm' }, { anzahl: 1, laenge: '2,50', einheit: 'm' }, { anzahl: 2, laenge: null }] });
    assert.deepEqual(b.cutlist, [
        { length: 2, quantity: 3, interlocking: false, note: '' },
        { length: 2.5, quantity: 1, interlocking: false, note: '' }
    ]);
});

test('Fehler: leere Bleche werden gemeldet, gute bleiben', () => {
    const r = skizzeAusText(JSON.stringify({ openbender_skizze: 1, bleche: [{ schenkel: [] }, { schenkel: [{ laenge: 30, richtung: 0 }] }] }));
    assert.equal(r.bleche.length, 1);
    assert.match(r.fehler, /Blech 1/);
    assert.ok(skizzeAusText('{"bleche":[]}').fehler);
});
