/**
 * Skizze aus Text: die Antwort von Claude (Claude-App, Projekt „Blechskizzen“,
 * Anweisung in docs/claude-blechskizzen.md) zu Profilen machen.
 *
 * Bastian fotografiert seine Handskizze (kariertes Papier, mehrere Bleche,
 * Längen in mm daneben, Winkel mit °). Claude liest das Foto und antwortet
 * mit einem JSON-Block. Der wird kopiert und in OpenBender eingefügt
 * (📋 Skizze einfügen). Diese Datei rechnet nur, ohne Oberfläche, damit sie
 * sich mit node --test prüfen lässt (tests/skizze/text.test.mjs).
 *
 * Format (Version 1):
 *   { "openbender_skizze": 1,
 *     "bleche": [ { "name": "…",
 *         "schenkel": [ { "laenge": 40, "richtung": 90 },
 *                       { "laenge": 300, "richtung": 0, "winkel": 90 },   // Winkel zwischen den Schenkeln
 *                       { "laenge": 15, "richtung": 250, "umschlag": true, "umschlag_seite": "links" },
 *                       { "laenge": null, "laenge_geschaetzt": 30, "richtung": 270 },
 *                       { "laenge": 25, "sicher": false, "richtung": 270 } ],
 *         "stueckliste": [ { "anzahl": 3, "laenge": 2, "einheit": "m" } ],
 *         "hinweis": "…" } ] }
 *
 *  laenge     Länge in mm wie geschrieben (Aussenmass), null = nicht lesbar
 *  laenge_geschaetzt  nur Platzhalter, wenn nichts dasteht (Verhältnis der Skizze)
 *  sicher     false = Zahl unsicher gelesen
 *  richtung   Zeichenrichtung des Schenkels auf dem Papier in Grad
 *             (0 = rechts, 90 = oben, 180 = links, 270 = unten), vom Anfang
 *             des Profils aus gelaufen
 *  winkel     auf dem Papier mit ° in die Ecke geschriebener Winkel an der
 *             Biegung VOR diesem Schenkel. Bastian schreibt den Winkel
 *             ZWISCHEN den Schenkeln (Innenwinkel, 90 = rechtwinklig,
 *             45 = spitz, 0 = Umschlag); die App rechnet ihn in den
 *             Biegewinkel um (180 − Winkel) und übernimmt ihn genau.
 *  winkel_geschaetzt  Winkel zwischen den Schenkeln, den Claude aus der
 *             Zeichnung schätzt (gleich gemessen wie winkel, wird
 *             eingerastet); fehlen beide, zählen nur die Richtungen.
 *             Die Seite der Biegung (links/rechts herum) kommt immer aus den
 *             Richtungen.
 *  umschlag   true = an der Biegung vor diesem Schenkel ist ein Umschlag
 *             (zugedrückt, 180°); umschlag_seite: auf welcher Seite des
 *             vorherigen Schenkels er auf dem Papier liegt (oben/unten/links/rechts)
 *
 * Ergebnis je Blech: Schritte wie api.profile.build (0° = rechts, 90° = oben,
 * turn positiv = links herum), Biegewinkel eingerastet wie bei der
 * Handskizze (SkizzenErkennung), Liste der offenen Schenkel (orange, PDF/DXF
 * gesperrt bis eingetragen), Stückliste in Meter.
 */

import { normWinkel, richtungEinrasten, biegewinkelEinrasten, UMSCHLAG_AB, UMSCHLAG_TURN } from './SkizzenErkennung.js';

export const FORMAT_KEY = 'openbender_skizze';
const SEITEN = { rechts: 0, oben: 90, links: 180, unten: 270 };
const PLATZHALTER = 20;          // mm, wenn weder Länge noch Schätzung da ist
const MAX_SCHENKEL = 60;

const zahl = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    const t = v.trim().replace(/\s*(mm|°|grad)$/i, '').replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
    return Number(t);
};

/** Winkel zwischen den Schenkeln (wie auf dem Papier) → Biegewinkel (0 = gerade, 90 = rechtwinklig) */
export function biegeAusInnen(innen) {
    if (innen === null || !(innen >= 0 && innen <= 180)) return null;
    return 180 - innen;
}

/**
 * JSON aus dem eingefügten Text holen: der ganze Text, ein ```-Block oder der
 * erste { … } mit "openbender_skizze" (falls die ganze Antwort kopiert wurde).
 * Rückgabe: Objekt oder { fehler }.
 */
export function jsonFinden(text) {
    const t = String(text || '').trim();
    if (!t) return { fehler: 'Die Zwischenablage ist leer. In der Claude-App zuerst den Block kopieren.' };
    const kandidaten = [t];
    const bloecke = t.match(/```[a-zA-Z]*\s*([\s\S]*?)```/g) || [];
    bloecke.forEach(b => kandidaten.push(b.replace(/^```[a-zA-Z]*\s*/, '').replace(/```$/, '')));
    const k = t.indexOf(FORMAT_KEY);
    if (k >= 0) {
        const a = t.lastIndexOf('{', k);
        const e = t.lastIndexOf('}');
        if (a >= 0 && e > a) kandidaten.push(t.slice(a, e + 1));
    }
    for (const c of kandidaten) {
        try {
            // typografische Anführungszeichen (Handy-Tastatur) zulassen
            const obj = JSON.parse(c.trim().replace(/[“”„]/g, '"'));
            if (obj && typeof obj === 'object' && Array.isArray(obj.bleche)) return obj;
        } catch (e) { /* nächster Kandidat */ }
    }
    return { fehler: 'Im eingefügten Text steht kein Skizzen-Block. Bitte in der Claude-App den Block mit „openbender_skizze“ kopieren (Kopier-Symbol am Block).' };
}

/** Stücklisten-Länge in Meter (einheit m, cm oder mm; ohne Einheit: unter 30 = m, sonst mm) */
export function laengeInMeter(laenge, einheit) {
    const l = zahl(laenge);
    if (!(l > 0)) return null;
    const e = String(einheit || '').trim().toLowerCase();
    if (e === 'm') return l;
    if (e === 'cm') return l / 100;
    if (e === 'mm') return l / 1000;
    return l < 30 ? l : l / 1000;
}

/** Ein Blech umrechnen. Rückgabe: { name, steps, direction, offen, umschlaege, cutlist, hinweise } */
export function blechUmrechnen(b, nr = 1, raster = 5) {
    const hinweise = [];
    const roh = (Array.isArray(b && b.schenkel) ? b.schenkel : []).slice(0, MAX_SCHENKEL).filter(s => s && typeof s === 'object');
    if (roh.length === 0) return { fehler: `Blech ${nr}: keine Schenkel erkannt.` };

    // Längen: geschrieben, sonst Schätzung/Platzhalter → offen
    const offen = [];
    const laengen = roh.map((s, i) => {
        const l = zahl(s.laenge);
        if (l > 0 && s.sicher !== false) return Math.round(l * 10) / 10;
        offen.push(i);
        const g = l > 0 ? l : zahl(s.laenge_geschaetzt);
        return g > 0 ? Math.round(g) : PLATZHALTER;
    });

    // Richtungen auf dem Papier; fehlt eine, geht es gerade weiter
    const richtungen = [];
    roh.forEach((s, i) => {
        const r = zahl(s.richtung);
        richtungen.push(r !== null ? normWinkel(r) : (i > 0 ? richtungen[i - 1] : 0));
    });

    const steps = [{ length: laengen[0], turn: 0 }];
    const umschlaege = [];
    for (let i = 1; i < roh.length; i++) {
        const s = roh[i];
        const t = normWinkel(richtungen[i] - richtungen[i - 1]);
        const geschrieben = biegeAusInnen(zahl(s.winkel));
        const geschaetzt = biegeAusInnen(zahl(s.winkel_geschaetzt));
        const bezug = geschrieben !== null ? geschrieben : (geschaetzt !== null ? geschaetzt : Math.abs(t));
        const istUmschlag = s.umschlag === true || bezug >= UMSCHLAG_AB;
        if (istUmschlag) {
            // Seite: positive Drehung (links herum) legt den Umschlag links vom vorherigen Schenkel
            let sign = t < 0 ? -1 : 1;
            const seite = SEITEN[String(s.umschlag_seite || '').toLowerCase()];
            if (seite !== undefined) {
                const links = (richtungen[i - 1] + 90) * Math.PI / 180;
                const sv = seite * Math.PI / 180;
                const dot = Math.cos(links) * Math.cos(sv) + Math.sin(links) * Math.sin(sv);
                if (Math.abs(dot) > 0.3) sign = dot > 0 ? 1 : -1;
            }
            steps.push({ length: laengen[i], turn: sign * UMSCHLAG_TURN });
            umschlaege.push(i);
            continue;
        }
        let biege;
        if (geschrieben !== null && geschrieben > 0) {
            biege = Math.min(geschrieben, UMSCHLAG_AB - raster);
        } else {
            const w = biegewinkelEinrasten(geschaetzt !== null && geschaetzt > 0 ? geschaetzt : t, raster);
            if (!w) {
                hinweise.push(`Schenkel ${i + 1}: keine Biegung erkennbar, als ${raster}° angelegt.`);
                biege = raster;
            } else biege = w.biege;
        }
        const sign = t < 0 ? -1 : 1;
        steps.push({ length: laengen[i], turn: sign * biege });
    }

    // Lage: der längste normale Schenkel liegt wie auf dem Papier (eingerastet)
    let summe = 0, lang = 0, langSumme = 0;
    steps.forEach((s, i) => {
        if (i > 0) summe += s.turn;
        if (!umschlaege.includes(i) && s.length > steps[lang].length) { lang = i; langSumme = summe; }
    });
    const direction = normWinkel(richtungEinrasten(richtungen[lang], raster) - langSumme);

    const cutlist = (Array.isArray(b.stueckliste) ? b.stueckliste : []).map(p => {
        const m = laengeInMeter(p && p.laenge, p && p.einheit);
        if (!(m > 0)) return null;
        return { length: Math.round(m * 1000) / 1000, quantity: Math.max(1, parseInt(p.anzahl, 10) || 1), interlocking: false, note: '' };
    }).filter(Boolean);

    if (typeof b.hinweis === 'string' && b.hinweis.trim()) hinweise.push(b.hinweis.trim().slice(0, 300));
    const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 60) : `Skizze ${nr}`;
    return { name, steps, direction, offen, umschlaege, cutlist, hinweise };
}

/** Eingefügter Text → { bleche: [...], fehler? } */
export function skizzeAusText(text, raster = 5) {
    const obj = jsonFinden(text);
    if (obj.fehler) return { bleche: [], fehler: obj.fehler };
    const bleche = [];
    const fehler = [];
    obj.bleche.forEach((b, i) => {
        const r = blechUmrechnen(b, i + 1, raster);
        if (r.fehler) fehler.push(r.fehler); else bleche.push(r);
    });
    if (bleche.length === 0) return { bleche, fehler: fehler[0] || 'Keine Bleche im Block.' };
    return fehler.length ? { bleche, fehler: fehler.join(' ') } : { bleche };
}
