/**
 * Fensterbank – Ausklinkplan
 *
 * Rechnet den Zuschnitt einer Fensterbank und zeigt, wo geschnitten, gekantet
 * und gefaltet wird. Zwei Ausführungen: Ecken falzen (nicht eingeschnitten,
 * z.B. farbbeschichtetes Aluminium) oder Ecken löten (ausgeklinkt mit
 * Lötlappen, z.B. Titanzink).
 *
 * Aufbau: Rechenkern (rechne, falten), Zeichnung (gleicher Code für Bildschirm
 * und PDF), PDF, Modul. Tests: `node --test tests/fensterbank/`
 *
 * Zuschnitt flach, Sichtseite oben, Masse in mm:
 *   x von links nach rechts, y von hinten (Fenster) nach vorne (Tropfkante)
 *   u = Abstand von der seitlichen Biegelinie nach aussen (links und rechts gleich)
 * Fertig gefaltet:
 *   X entlang der Fensterbank, Y vom Fenster nach vorne, Z nach oben
 */

const PT = 0.3528;                       // 1 pt in mm
const DUNKEL = [27, 34, 36], MATT = [91, 104, 109], BLAU = [31, 111, 196], ROT = [192, 40, 28], GRUEN = [15, 107, 97];
const BLECH = [238, 242, 242], LINIE = [200, 208, 210];

/** Beispielwerte. Bastians übliche Masse sind noch offen (30.12.2026). */
export const STANDARD = Object.freeze({
    ausfuehrung: 'falzen',   // 'falzen' | 'loeten'
    vorne: 'lappen',         // 'lappen' = Tropfkante seitlich geschlossen | 'offen' = ausgeklinkt
    stueck: 1,
    luft: 2,                 // je Seite
    hinten: 20,              // Aufkantung am Fenster
    seite: 20,               // Seitenaufkantung
    putz: 10,                // Putzkante oben an der Seite, nach aussen
    ueberstand: 40,          // Fläche vor der Fassade, dort keine Putzkante
    tropf: 25,               // Tropfkante
    rueck: 10,               // Rückkantung unten an der Tropfkante
    lappen: 30,              // Lappen, der die Tropfkante seitlich schliesst
    loetlappen: 10           // Lötlappen hinten
});

export const FELDER = {
    licht: ['Lichte Breite', 'zwischen den Leibungen'],
    tiefe: ['Tiefe der Fläche', 'Fenster bis Vorderkante'],
    stueck: ['Stück', ''],
    luft: ['Luft je Seite', ''],
    hinten: ['Aufkantung hinten', 'am Fenster, 90° hoch'],
    seite: ['Aufkantung Seite', '90° hoch'],
    putz: ['Putzkante', 'oben nach aussen, 0 = keine'],
    ueberstand: ['Überstand', 'Fläche vor der Fassade'],
    tropf: ['Tropfkante', '90° runter'],
    rueck: ['Rückkantung', 'unten nach innen, 0 = keine'],
    lappen: ['Lappen vorne', 'schliesst die Tropfkante'],
    loetlappen: ['Lötlappen hinten', '']
};
const ECKMASSE = ['luft', 'hinten', 'seite', 'putz', 'ueberstand', 'tropf', 'rueck', 'lappen', 'loetlappen'];

export class FensterbankFehler extends Error {
    constructor(text, feld) { super(text); this.name = 'FensterbankFehler'; this.feld = feld; }
}

const leer = (w) => w === '' || w === null || w === undefined;

/** Zahl aus einer Eingabe, Komma oder Punkt. */
function zahl(e, feld, min) {
    const w = e[feld], z = typeof w === 'number' ? w : Number(String(w ?? '').trim().replace(',', '.'));
    if (leer(w) || !Number.isFinite(z)) throw new FensterbankFehler(`${FELDER[feld][0]}: Bitte eine Zahl eingeben.`, feld);
    if (z < min) throw new FensterbankFehler(`${FELDER[feld][0]}: mindestens ${min}.`, feld);
    return z;
}

/** Zahl fürs Anzeigen: höchstens eine Nachkommastelle, ohne ",0". */
export const fmt = (z) => (Math.round(z * 10) / 10).toFixed(1).replace(/\.0$/, '').replace('.', ',').replace(/^-0$/, '0');

const gleich = (a, b) => Math.abs(a - b) < 1e-9;
const eindeutig = (liste) => [...liste].sort((a, b) => a - b).filter((v, i, l) => !i || !gleich(v, l[i - 1]));

/** Doppelte Punkte und Punkte auf einer Geraden entfernen. */
function saeubern(p) {
    let l = p.filter((q, i) => { const v = p[(i + p.length - 1) % p.length]; return !(gleich(q[0], v[0]) && gleich(q[1], v[1])); });
    for (;;) {
        const n = l.filter((q, i) => {
            const a = l[(i + l.length - 1) % l.length], b = l[(i + 1) % l.length];
            return Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) > 1e-9;
        });
        if (n.length === l.length) return l;
        l = n;
    }
}

export const flaeche = (p) => Math.abs(p.reduce((t, a, i) => { const b = p[(i + 1) % p.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

// =============================================================================
// Rechenkern
// =============================================================================

/**
 * @param {object} eingabe  siehe STANDARD, dazu licht und tiefe
 * @returns Zuschnitt mit Kontur, Schnitten, Biegelinien, Falten und Teilflächen
 */
export function rechne(eingabe) {
    const e = { ...STANDARD, ...eingabe };
    const falz = e.ausfuehrung !== 'loeten';
    const zu = e.vorne === 'lappen';

    const licht = zahl(e, 'licht', 1), T = zahl(e, 'tiefe', 1), stueck = Math.round(zahl(e, 'stueck', 1));
    const luft = zahl(e, 'luft', 0), h = zahl(e, 'hinten', 1), s = zahl(e, 'seite', 1), p = zahl(e, 'putz', 0);
    const ue = p > 0 || zu ? zahl(e, 'ueberstand', 0) : 0;
    const t = zahl(e, 'tropf', 1), r = zahl(e, 'rueck', 0);
    const L = zu ? zahl(e, 'lappen', 1) : 0;
    const q = falz ? 0 : zahl(e, 'loetlappen', 0);
    const B = licht - 2 * luft;
    const k = Math.min(h, s);                      // Höhe der hinteren Ecke
    const zurueck = Math.max(ue, falz && zu ? s : 0);  // Putzkante endet so weit hinter der Vorderkante

    const fehler = (text, feld) => { throw new FensterbankFehler(text, feld); };
    if (B <= 2 * Math.max(k, r, q)) fehler('Die lichte Breite ist zu klein für diese Kantungen.', 'licht');
    if (falz && zu && L < s) fehler(`Der Lappen vorne muss mindestens so breit sein wie die Aufkantung Seite (${fmt(s)} mm), sonst geht die Falte nicht auf.`, 'lappen');
    if (T <= Math.max(L, q, s, r)) fehler('Die Tiefe ist zu klein für diese Kantungen.', 'tiefe');
    if (p > 0 && T <= zurueck + p) fehler('Der Überstand ist zu gross, es bleibt keine Putzkante übrig.', 'ueberstand');

    const E = Math.max(s + p, L, q);               // seitliche Zugabe je Seite
    const W = B + 2 * E, H = h + T + t + r;
    const yr = h, yf = h + T, yt = yf + t, yp = yf - zurueck;

    // --- linke Seite in (u, y), von hinten nach vorne ---------------------------
    const seite = [[0, 0], [0, h - k]];
    if (falz) seite.push([k, h - k], [k, h]);
    else if (q > 0) seite.push([q, h - k], [q, h]);
    else seite.push([0, h]);
    if (p > 0) seite.push([s + p, h], [s + p, yp - p], [s, yp]);
    else seite.push([s, h]);
    if (falz && zu) seite.push([s, yf - s], [L, yf - s], [L, yt], [0, yt]);
    else if (zu) seite.push([s, yf], [L, yf], [L, yt], [0, yt]);
    else seite.push([s, yf], [0, yf], [0, yt]);
    seite.push([-r, H]);

    const lx = (u) => E - u, rx = (u) => E + B + u;
    const kontur = saeubern([...seite.map(([u, y]) => [lx(u), y]).reverse(), ...seite.map(([u, y]) => [rx(u), y])]);

    // --- Teilflächen: flach und fertig gefaltet ---------------------------------
    const teile = [];
    const mitte = (name, pts, karte) => teile.push({ name, seite: '', pts, karte: ([x, y]) => karte(x - E, y) });
    const beide = (name, pts, karte) => {
        const sauber = saeubern(pts);
        teile.push({ name, seite: 'L', pts: sauber.map(([u, y]) => [lx(u), y]), karte: ([x, y]) => karte(E - x, y) });
        teile.push({ name, seite: 'R', pts: sauber.map(([u, y]) => [rx(u), y]), karte: ([x, y]) => { const [X, Y, Z] = karte(x - E - B, y); return [B - X, Y, Z]; } });
    };
    mitte('flaeche', [[E, yr], [E + B, yr], [E + B, yf], [E, yf]], (x, y) => [x, y - yr, 0]);
    mitte('hinten', [[E, 0], [E + B, 0], [E + B, yr], [E, yr]], (x, y) => [x, 0, yr - y]);
    mitte('tropf', [[E, yf], [E + B, yf], [E + B, yt], [E, yt]], (x, y) => [x, T, yf - y]);
    if (r > 0) mitte('rueck', [[E, yt], [E + B, yt], [E + B - r, H], [E + r, H]], (x, y) => [x, T - (y - yt), -t]);
    beide('seite', falz && zu ? [[0, yr], [s, yr], [s, yf - s], [0, yf]] : [[0, yr], [s, yr], [s, yf], [0, yf]], (u, y) => [0, y - yr, u]);
    if (p > 0) beide('putz', [[s, yr], [s + p, yr], [s + p, yp - p], [s, yp]], (u, y) => [-(u - s), y - yr, s]);
    if (falz) {
        beide('eckeH', [[0, yr], [0, yr - k], [k, yr - k]], (u, y) => [u, 0, yr - y]);      // liegt hinter der Aufkantung
        beide('eckeS', [[0, yr], [k, yr - k], [k, yr]], (u, y) => [yr - y, 0, u]);          // hängt an der Seite
    } else if (q > 0) beide('loet', [[0, yr - k], [q, yr - k], [q, yr], [0, yr]], (u, y) => [0, u, yr - y]);
    if (zu) beide('lappen', falz ? [[0, yf], [s, yf - s], [L, yf - s], [L, yt], [0, yt]] : [[0, yf], [L, yf], [L, yt], [0, yt]], (u, y) => [0, T - u, yf - y]);

    // --- Linien -----------------------------------------------------------------
    // richtung: 'hoch' = zur Sichtseite, 'runter' = von der Sichtseite weg
    const biegen = [], falten = [], schnitte = [];
    const quer = (name, y, richtung, f) => biegen.push({ name, a: [E, y], b: [E + B, y], richtung, teile: f, seite: '' });
    const paar = (ziel, name, a, b, richtung, f) => {
        ziel.push({ name, a: [lx(a[0]), a[1]], b: [lx(b[0]), b[1]], richtung, teile: f, seite: 'L' });
        ziel.push({ name, a: [rx(a[0]), a[1]], b: [rx(b[0]), b[1]], richtung, teile: f, seite: 'R' });
    };
    quer('Aufkantung hinten', yr, 'hoch', ['flaeche', 'hinten']);
    quer('Tropfkante', yf, 'runter', ['flaeche', 'tropf']);
    if (r > 0) quer('Rückkantung', yt, 'runter', ['tropf', 'rueck']);
    paar(biegen, 'Aufkantung Seite', [0, yr], [0, yf], 'hoch', ['flaeche', 'seite']);
    if (p > 0) paar(biegen, 'Putzkante', [s, yr], [s, yp], 'runter', ['seite', 'putz']);
    if (falz) {
        paar(biegen, 'Ecke hinten', [0, yr - k], [0, yr], 'runter', ['hinten', 'eckeH']);
        paar(biegen, 'Ecke hinten', [0, yr], [k, yr], 'hoch', ['seite', 'eckeS']);
        paar(falten, 'Falte hinten', [0, yr], [k, yr - k], 'hoch', ['eckeH', 'eckeS']);
    } else if (q > 0) {
        paar(biegen, 'Lötlappen', [0, yr - k], [0, yr], 'hoch', ['hinten', 'loet']);
        paar(schnitte, 'Schnitt', [0, yr], [Math.min(q, s + p), yr]);
    }
    if (zu) {
        paar(biegen, 'Lappen vorne', [0, yf], [0, yt], 'runter', ['tropf', 'lappen']);
        if (falz) paar(falten, 'Falte vorne', [0, yf], [s, yf - s], 'runter', ['seite', 'lappen']);
        else paar(schnitte, 'Schnitt', [0, yf], [Math.min(s, L), yf]);
    }

    const erg = {
        eingabe: e, falz, zu, stueck, licht, luft, B, T, h, s, p, ue, t, r, L, q, k, E, W, H, yr, yf, yt, yp,
        kontur, schnitte, biegen, falten, teile
    };

    // --- Anreissmasse von der linken und der hinteren Kante -----------------------
    const senkrecht = new Map(), waagrecht = new Map();
    const merke = (m, v, name) => { const key = v.toFixed(3); if (!m.has(key)) m.set(key, { mass: v, namen: [] }); const n = m.get(key).namen; if (!n.includes(name)) n.push(name); };
    biegen.forEach((l) => { if (l.name !== 'Ecke hinten') { if (gleich(l.a[0], l.b[0])) merke(senkrecht, l.a[0], l.name); else merke(waagrecht, l.a[1], l.name); } });
    const reihe = (m) => [...m.values()].sort((a, b) => a.mass - b.mass);
    erg.anreissen = { vonLinks: reihe(senkrecht), vonHinten: reihe(waagrecht) };

    // --- Rechenweg ----------------------------------------------------------------
    const teileE = [];
    if (gleich(E, s + p)) teileE.push(p > 0 ? `Aufkantung Seite ${fmt(s)} + Putzkante ${fmt(p)}` : `Aufkantung Seite ${fmt(s)}`);
    else teileE.push(gleich(E, L) ? `Lappen vorne ${fmt(L)}, breiter als Seite und Putzkante` : `Lötlappen ${fmt(q)}`);
    erg.rechenweg = [
        `Fertige Breite = lichte Breite − 2 × Luft = ${fmt(licht)} − 2 × ${fmt(luft)} = ${fmt(B)} mm`,
        `Zugabe je Seite = ${teileE[0]} = ${fmt(E)} mm`,
        `Zuschnitt Breite = ${fmt(B)} + 2 × ${fmt(E)} = ${fmt(W)} mm`,
        `Zuschnitt Tiefe = hinten ${fmt(h)} + Fläche ${fmt(T)} + Tropfkante ${fmt(t)}${r > 0 ? ` + Rückkantung ${fmt(r)}` : ''} = ${fmt(H)} mm`,
        ...(falz ? [`Falte hinten: 45° von der Flächenecke nach aussen, ${fmt(k)} × ${fmt(k)} mm (kleineres Mass von hinten und Seite)`] : q > 0 ? [`Lötlappen hinten: ${fmt(q)} × ${fmt(k)} mm`] : []),
        ...(falz && zu ? [`Falte vorne: 45° von der Flächenecke nach aussen, ${fmt(s)} × ${fmt(s)} mm (Aufkantung Seite). Nur bei 45° liegt der Lappen flach an der Seite.`] : []),
        ...(p > 0 ? [`Putzkante endet ${fmt(zurueck)} mm hinter der Vorderkante${gleich(zurueck, ue) ? ' (Überstand)' : ' (Beginn der Falte)'}, Ende unter 45° abgeschrägt`] : []),
        'Ohne Biegeabzug gerechnet. Alle Kantungen 90° zur Fläche.'
    ];
    erg.warnungen = [];
    if (zu && L > ue) erg.warnungen.push(`Der Lappen vorne (${fmt(L)} mm) ist breiter als der Überstand (${fmt(ue)} mm). Er stösst hinten an die Fassade.`);
    if (falz && !zu) erg.warnungen.push('Vorne nur ausgeklinkt: Die Tropfkante bleibt seitlich offen.');

    erg.proben = proben(erg);
    erg.ok = erg.proben.every((x) => x.ok);
    return erg;
}

const abstand = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

/** Prüft rechnerisch, ob der Zuschnitt gefaltet aufgeht. */
function proben(r) {
    const teil = (name, seite) => r.teile.find((x) => x.name === name && (x.seite === seite || x.seite === ''));
    let spalt = 0;
    for (const l of [...r.biegen, ...r.falten]) {
        const [a, b] = l.teile.map((n) => teil(n, l.seite));
        for (const p of [l.a, l.b]) spalt = Math.max(spalt, abstand(a.karte(p), b.karte(p)));
    }
    let dehnung = 0;
    for (const x of r.teile) for (const p of x.pts) for (const q of x.pts) dehnung = Math.max(dehnung, Math.abs(abstand(p, q) - abstand(x.karte(p), x.karte(q))));
    const summe = r.teile.reduce((t, x) => t + flaeche(x.pts), 0);
    const diff = Math.abs(summe - flaeche(r.kontur));
    return [
        { name: `Gefaltet treffen sich alle Kanten (grösster Spalt ${spalt.toFixed(2).replace('.', ',')} mm)`, ok: spalt < 0.001 },
        { name: 'Kein Teil wird beim Falten gedehnt oder gestaucht', ok: dehnung < 0.001 },
        { name: 'Alle Teile zusammen ergeben genau den Zuschnitt', ok: diff < 0.01 }
    ];
}

/** Arbeitsfolge als Vorschlag. */
export function arbeitsfolge(r) {
    const vorne = r.r > 0 ? 'Rückkantung und Tropfkante' : 'Tropfkante';
    return [
        `Zuschneiden auf ${fmt(r.W)} × ${fmt(r.H)} mm und Biegelinien anreissen.`,
        r.falz ? 'Schwarze Linien ausklinken. Rote Falten nicht einschneiden.' : 'Schwarze Linien ausklinken und einschneiden.',
        `${vorne} kanten, nur zwischen den beiden Seitenlinien.`,
        ...(r.p > 0 ? ['Putzkanten 90° nach aussen kanten.'] : []),
        ...(r.falz
            ? ['Aufkantung hinten und Seiten hochstellen, hintere Falte dabei zudrücken und hinter die Aufkantung legen.',
                ...(r.zu ? ['Vordere Falte zudrücken: Der Lappen liegt aussen an der Seite und schliesst die Tropfkante.'] : [])]
            : [r.q > 0 ? 'Aufkantung hinten und Seiten hochstellen, Lötlappen an die Seite legen und löten.' : 'Aufkantung hinten und Seiten hochstellen, Ecken stumpf löten.',
                ...(r.zu ? ['Lappen vorne nach hinten umlegen und unter der Fläche löten.'] : [])])
    ];
}

// =============================================================================
// Zeichnung: gleicher Code für Bildschirm (SVG) und PDF, Einheit mm
// =============================================================================

const escX = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Zeichenstift, der SVG-Text sammelt. */
export function svgStift() {
    const teile = [];
    const n = (z) => Number(z.toFixed(3));
    const rgb = (f) => `rgb(${f.join(',')})`;
    return {
        teile,
        breite: (t, o = {}) => String(t).length * (o.fs || 8) * PT * 0.54,
        linie(x1, y1, x2, y2, o = {}) {
            teile.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${rgb(o.farbe || DUNKEL)}" stroke-width="${o.b || 0.25}"${o.strich ? ` stroke-dasharray="${o.strich.join(' ')}"` : ''} stroke-linecap="${o.strich ? 'butt' : 'round'}"/>`);
        },
        vieleck(p, o = {}) {
            teile.push(`<polygon points="${p.map((a) => `${n(a[0])},${n(a[1])}`).join(' ')}" fill="${o.fuellung ? rgb(o.fuellung) : 'none'}" stroke="${o.b === 0 ? 'none' : rgb(o.farbe || DUNKEL)}" stroke-width="${o.b || 0.4}" stroke-linejoin="round"/>`);
        },
        text(x, y, t, o = {}) {
            const fs = (o.fs || 8) * PT;
            const anker = { left: 'start', right: 'end' }[o.align] || 'middle';
            teile.push(`<text x="${n(x)}" y="${n(y)}" dy="0.35em" font-size="${n(fs)}" text-anchor="${anker}" fill="${rgb(o.farbe || DUNKEL)}"${o.fett ? ' font-weight="700"' : ''}${o.winkel ? ` transform="rotate(${-o.winkel} ${n(x)} ${n(y)})"` : ''}>${escX(t)}</text>`);
        }
    };
}

const svgRahmen = (st, b, h, titel, stil = '') => `<svg class="bank-svg" viewBox="0 0 ${b} ${h}" role="img" aria-label="${escX(titel)}"${stil ? ` style="${stil}"` : ''}>${st.teile.join('')}</svg>`;

/**
 * Stückweise Abbildung: Jeder Abschnitt wird mindestens `min` breit gezeichnet,
 * der Rest massstäblich verteilt. So bleiben schmale Kantungen lesbar.
 */
export function zerrung(stellen, laenge, min) {
    const d = stellen.slice(1).map((v, i) => v - stellen[i]);
    const m = Math.min(min, laenge / d.length);
    const summe = (c) => d.reduce((t, v) => t + Math.max(m, c * v), 0);
    let a = 0, b = laenge / Math.max(...d);
    for (let i = 0; i < 60; i++) { const c = (a + b) / 2; if (summe(c) > laenge) b = c; else a = c; }
    const pos = [0];
    d.forEach((v) => pos.push(pos[pos.length - 1] + Math.max(m, a * v)));
    return (v) => {
        let i = 1;
        while (i < stellen.length - 1 && v > stellen[i] + 1e-9) i++;
        return pos[i - 1] + (v - stellen[i - 1]) / (stellen[i] - stellen[i - 1]) * (pos[i] - pos[i - 1]);
    };
}

const STRICH_HOCH = [2, 1.1], STRICH_RUNTER = [0.5, 0.8];

function zeichneLinien(st, linien, X, Y, art) {
    for (const l of linien) {
        const o = art === 'falte' ? { farbe: ROT, b: 0.6 } : art === 'schnitt' ? { b: 0.5 } : { farbe: BLAU, b: 0.4, strich: l.richtung === 'hoch' ? STRICH_HOCH : STRICH_RUNTER };
        st.linie(X(l.a[0]), Y(l.a[1]), X(l.b[0]), Y(l.b[1]), o);
    }
}

/** Masskette. `quer` = waagrecht bei y = lage, sonst senkrecht bei x = lage. Zu schmale Zahlen werden versetzt. */
function masskette(st, stellen, P, lage, { quer = true, nach = -1, fs = 8, fett = true, gesamt = false } = {}) {
    const z = fs * PT, liste = gesamt ? [stellen[0], stellen[stellen.length - 1]] : stellen;
    const punkt = (a, b) => (quer ? [a, b] : [b, a]);
    const l = (a1, b1, a2, b2, o) => st.linie(...punkt(a1, b1), ...punkt(a2, b2), o);
    l(P(liste[0]), lage, P(liste[liste.length - 1]), lage, { farbe: MATT, b: 0.18 });
    liste.forEach((v) => { const a = P(v), k = z * 0.32; st.linie(...(quer ? [a - k, lage + k, a + k, lage - k] : [lage - k, a + k, lage + k, a - k]), { b: 0.3 }); });
    let versetzt = 0;
    for (let i = 1; i < liste.length; i++) {
        const a = P(liste[i - 1]), b = P(liste[i]), t = fmt(liste[i] - liste[i - 1]), m = (a + b) / 2;
        const platz = quer ? st.breite(t, { fs, fett }) + 0.8 : z * 1.05;
        const passt = Math.abs(b - a) >= platz;
        versetzt = passt ? 0 : versetzt + 1;
        const stufe = passt ? 0 : ((versetzt - 1) % 2) + 1;
        const bt = st.breite(t, { fs, fett });
        const weg = quer ? z * (0.75 + stufe * 1.15) : z * 0.5 + (stufe ? stufe * (bt + 1) - bt * 0.4 : 0);
        if (stufe) l(m, lage, m, lage + nach * (weg - (quer ? z * 0.5 : 0.4)), { farbe: MATT, b: 0.15 });
        if (quer) st.text(m, lage + nach * weg, t, { fs, fett });
        else st.text(lage + nach * weg, m, t, { fs, fett, align: nach < 0 ? 'right' : 'left' });
    }
}

/** Ganzer Zuschnitt in den Kasten {x, y, b, h}. Eckbereiche vergrössert. */
export function zeichnePlan(st, r, kasten, { fs = 8, nurForm = false } = {}) {
    const z = fs * PT, rand = nurForm ? { l: 0, r: 0, o: 0, u: 0 } : { l: z * 5, r: z * 9.5, o: z * 4.6, u: z * 2.8 };
    const links = r.kontur.filter((p) => p[0] < r.W / 2);
    const xAlle = eindeutig([...r.kontur.map((p) => p[0]), ...r.biegen.flatMap((l) => [l.a[0], l.b[0]])]);
    const yAlle = eindeutig([...r.kontur.map((p) => p[1]), ...r.biegen.flatMap((l) => [l.a[1], l.b[1]])]);
    const zx = zerrung(xAlle, kasten.b - rand.l - rand.r, z * 2.5), zy = zerrung(yAlle, kasten.h - rand.o - rand.u, z * 1.75);
    const X = (v) => kasten.x + rand.l + zx(v), Y = (v) => kasten.y + rand.o + zy(v);

    st.vieleck(r.kontur.map((p) => [X(p[0]), Y(p[1])]), { fuellung: BLECH, b: 0.5 });
    zeichneLinien(st, r.biegen, X, Y);
    zeichneLinien(st, r.falten, X, Y, 'falte');
    zeichneLinien(st, r.schnitte, X, Y, 'schnitt');

    if (nurForm) return;

    // Ketten: oben Schnitte hinten und senkrechte Biegelinien, unten Schnittpunkte vorne, links Schnitte, rechts Biegelinien
    const yHalb = (r.yr + r.yf) / 2;
    const spiegel = (l) => eindeutig([...l, ...l.map((v) => r.W - v)]);
    masskette(st, [0, r.W], X, Y(0) - z * 3, { fs, gesamt: true });
    masskette(st, spiegel([0, r.E, ...links.filter((p) => p[1] <= r.yr + 1e-9).map((p) => p[0]), ...r.anreissen.vonLinks.map((a) => a.mass).filter((v) => v < r.W / 2)]), X, Y(0) - z * 1.0, { fs });
    masskette(st, spiegel([0, ...links.filter((p) => p[1] > yHalb).map((p) => p[0])]), X, Y(r.H) + z * 0.8, { fs, nach: 1 });
    masskette(st, eindeutig([0, ...links.map((p) => p[1]), r.H]), Y, X(0) - z * 0.9, { quer: false, fs });
    masskette(st, eindeutig([0, ...r.anreissen.vonHinten.map((a) => a.mass), r.H]), Y, X(r.W) + z * 0.9, { quer: false, nach: 1, fs });
    masskette(st, [0, r.H], Y, X(r.W) + z * 5.2, { quer: false, nach: 1, fs, gesamt: true });

    // Beschriftung
    const xm = X(r.W / 2), lab = { fs: fs * 0.95, farbe: MATT };
    const mitte = (a, b) => (Y(a) + Y(b)) / 2;
    st.text(xm, mitte(0, r.yr), 'Aufkantung hinten, 90° hoch', lab);
    st.text(xm, mitte(r.yr, r.yf), 'Fläche, Sichtseite oben', { ...lab, fs: fs * 1.1 });
    st.text(xm, mitte(r.yf, r.yt), 'Tropfkante, 90° runter', lab);
    if (r.r > 0) st.text(xm, mitte(r.yt, r.H), 'Rückkantung, nach innen', lab);
    const xi = X(r.E) + z * 0.6, rot = { fs: fs * 0.95, farbe: ROT, fett: true, align: 'left' };
    if (r.falz) st.text(xi, Y(r.yr) + z * 0.9, 'Falte, nicht einschneiden', rot);
    if (r.falz && r.zu) st.text(xi, Y(r.yf) - z * 0.9, 'Falte, nicht einschneiden', rot);
    if (!r.falz && r.q > 0) st.text(xi, Y(r.yr) + z * 0.9, 'Lötlappen hinten', { ...lab, align: 'left' });
}

/** Strecke auf ein Rechteck kürzen (Liang-Barsky), null = ausserhalb. */
function kuerzen(a, b, k) {
    let t0 = 0, t1 = 1;
    const d = [b[0] - a[0], b[1] - a[1]];
    for (const [p, q] of [[-d[0], a[0] - k.x0], [d[0], k.x1 - a[0]], [-d[1], a[1] - k.y0], [d[1], k.y1 - a[1]]]) {
        if (Math.abs(p) < 1e-12) { if (q < -1e-9) return null; continue; }
        const t = q / p;
        if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    }
    if (t0 > t1 + 1e-12) return null;
    return [[a[0] + t0 * d[0], a[1] + t0 * d[1]], [a[0] + t1 * d[0], a[1] + t1 * d[1]]];
}

/** Ausschnitt der linken Ecke im Zuschnitt. */
export function eckBereich(r, welche) {
    const x1 = Math.min(r.E + Math.max(r.k, r.r) + 22, r.W / 2);
    return welche === 'hinten'
        ? { x0: 0, x1, y0: 0, y1: Math.min(r.yr + 30, r.yf) }
        : { x0: 0, x1, y0: Math.max(r.yr, Math.min(r.yf - (r.zu ? r.s : 0), r.p > 0 ? r.yp - r.p : r.yf) - 14), y1: r.H };
}

/** Linke Ecke unverzerrt, Massstab `s` (1 = 1:1), linke obere Ecke der Zeichnung bei (x, y). */
export function zeichneEcke(st, r, welche, x, y, s, { fs = 8 } = {}) {
    const k = eckBereich(r, welche), z = fs * PT;
    const X = (v) => x + (v - k.x0) * s, Y = (v) => y + (v - k.y0) * s;
    // Blech: Teilflächen auf den Ausschnitt gekürzt füllen
    for (const t of r.teile.filter((t0) => t0.seite !== 'R')) {
        let p = t.pts;
        for (const [achse, grenze, vz] of [[0, k.x1, 1], [1, k.y0, -1], [1, k.y1, 1]]) {
            const drin = (a) => vz * (a[achse] - grenze) <= 1e-9;
            p = p.flatMap((a, i) => {
                const b = p[(i + 1) % p.length], aus = drin(a) ? [a] : [];
                if (drin(a) !== drin(b)) { const f = (grenze - a[achse]) / (b[achse] - a[achse]); aus.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])]); }
                return aus;
            });
        }
        if (p.length > 2 && flaeche(p) > 1e-6) st.vieleck(p.map((a) => [X(a[0]), Y(a[1])]), { fuellung: BLECH, b: 0 });
    }
    const strecken = (l) => l.map((o) => { const q = kuerzen(o.a, o.b, k); return q && abstand(q[0], q[1]) > 1e-6 ? { ...o, a: q[0], b: q[1] } : null; }).filter(Boolean);
    zeichneLinien(st, strecken(r.kontur.map((a, i) => ({ a, b: r.kontur[(i + 1) % r.kontur.length] }))), X, Y, 'schnitt');
    zeichneLinien(st, strecken(r.biegen), X, Y);
    zeichneLinien(st, strecken(r.schnitte), X, Y, 'schnitt');
    zeichneLinien(st, strecken(r.falten), X, Y, 'falte');

    const im = (p) => p[0] <= k.x1 + 1e-9 && p[1] >= k.y0 - 1e-9 && p[1] <= k.y1 + 1e-9;
    const punkte = [...r.kontur, ...r.biegen.flatMap((l) => [l.a, l.b]), ...r.falten.flatMap((l) => [l.a, l.b])].filter(im);
    const xs = eindeutig([0, ...punkte.map((p) => p[0])]), ys = eindeutig(punkte.map((p) => p[1]));
    if (welche === 'hinten') masskette(st, xs, X, Y(k.y0) - z * 0.9, { fs });
    else masskette(st, xs, X, Y(k.y1) + z * 0.9, { fs, nach: 1 });
    masskette(st, ys, Y, X(0) - z * 0.9, { quer: false, fs });
    return { b: (k.x1 - k.x0) * s, h: (k.y1 - k.y0) * s };
}

/** Fertig gefaltete Fensterbank schräg von vorne links. Länge und Tiefe verkürzt. */
export function zeichneFertig(st, r0, kasten, { fs = 8 } = {}) {
    const g = Math.max(r0.s, r0.h, r0.t, r0.L);
    const tief = Math.min(r0.T, Math.max(g * 3.2, r0.ue + r0.p + g * 1.6, r0.L + g));
    const lang = Math.min(r0.licht, 2 * r0.luft + Math.max(g * 6, 2.4 * Math.max(r0.k, r0.r, r0.q)));
    const r = rechne({ ...r0.eingabe, licht: lang, tiefe: tief });
    // Blickrichtung fest: Drehung um die Hochachse, dann von oben
    const w = 38 * Math.PI / 180, o = 27 * Math.PI / 180;
    const bild = ([X, Y, Z]) => { const a = X * Math.cos(w) + Y * Math.sin(w), b = -X * Math.sin(w) + Y * Math.cos(w); return [a, b * Math.sin(o) - Z * Math.cos(o)]; };
    // Reihenfolge von hinten nach vorne für genau diesen Blick (von vorne links oben)
    const rang = { eckeS: 1, eckeH: 2, hinten: 3, rueck: 4, 'lappen R': 5, 'putz R': 6, 'seite R': 7, 'loet R': 8, flaeche: 9, 'loet L': 10, 'seite L': 11, 'lappen L': 12, 'putz L': 13, tropf: 14 };
    const farbe = { flaeche: [214, 222, 223], hinten: [186, 199, 201], tropf: [168, 184, 187], rueck: [150, 166, 169], putz: [120, 178, 169], lappen: [214, 140, 96], loet: [214, 140, 96], eckeH: [214, 140, 96], eckeS: [214, 140, 96], seite: [150, 197, 190] };
    const nr = (t) => rang[t.name] || rang[`${t.name} ${t.seite}`];
    const liste = [...r.teile].sort((a, b) => nr(a) - nr(b)).map((t) => ({ t, p: t.pts.map((q) => bild(t.karte(q))) }));
    const alle = liste.flatMap((l) => l.p), x0 = Math.min(...alle.map((p) => p[0])), x1 = Math.max(...alle.map((p) => p[0])), y0 = Math.min(...alle.map((p) => p[1])), y1 = Math.max(...alle.map((p) => p[1]));
    const s = Math.min(kasten.b / (x1 - x0), kasten.h / (y1 - y0));
    const dx = kasten.x + (kasten.b - (x1 - x0) * s) / 2, dy = kasten.y + (kasten.h - (y1 - y0) * s) / 2;
    liste.forEach(({ t, p }) => st.vieleck(p.map((q) => [dx + (q[0] - x0) * s, dy + (q[1] - y0) * s]), { fuellung: farbe[t.name], b: 0.3 }));
    const wo = (pt) => { const q = bild(pt); return [dx + (q[0] - x0) * s, dy + (q[1] - y0) * s]; };
    const l = { fs, fett: true };
    st.text(...wo([r.B / 2, r.T / 2, 0]), 'Fläche', l);
    st.text(...wo([r.B / 2, r.T, -r.t / 2]), 'Tropfkante', l);
    st.text(...wo([r.B / 2, 0, r.h / 2]), 'Fenster', l);
}

// =============================================================================
// PDF
// =============================================================================

const PDF_ERSATZ = { '−': '-', '–': '-', '—': '-', '„': '"', '“': '"', '”': '"', '…': '...' };
const pdfText = (t) => String(t).replace(/[^\x00-\xff]/g, (c) => PDF_ERSATZ[c] || '?');

function pdfStift(doc) {
    const schrift = (o) => { doc.setFont('helvetica', o.fett ? 'bold' : 'normal'); doc.setFontSize(o.fs || 8); doc.setTextColor(...(o.farbe || DUNKEL)); };
    return {
        breite(t, o = {}) { schrift(o); return doc.getTextWidth(pdfText(t)); },
        linie(x1, y1, x2, y2, o = {}) {
            doc.setDrawColor(...(o.farbe || DUNKEL)); doc.setLineWidth(o.b || 0.25);
            if (o.strich) doc.setLineDashPattern(o.strich, 0);
            doc.line(x1, y1, x2, y2);
            if (o.strich) doc.setLineDashPattern([], 0);
        },
        vieleck(p, o = {}) {
            doc.setDrawColor(...(o.farbe || DUNKEL)); doc.setLineWidth(o.b || 0.4);
            if (o.fuellung) doc.setFillColor(...o.fuellung);
            doc.lines(p.slice(1).map((a, i) => [a[0] - p[i][0], a[1] - p[i][1]]), p[0][0], p[0][1], [1, 1], o.b === 0 ? 'F' : o.fuellung ? 'FD' : 'S', true);
        },
        text(x, y, t, o = {}) {
            schrift(o);
            doc.text(pdfText(t), x, y + (o.fs || 8) * PT * 0.35, { align: o.align || 'center' });
        }
    };
}

/**
 * PDF: Ausklinkplan, Ecken 1:1, Anreissmasse mit Rechenweg (A4 quer).
 * @param {object} kopf  Projektdaten und { bank: Name }
 * @param {object} opt   { beispiel: true = Eckmasse nicht bestätigt, datum }
 */
export function pdfFensterbank(JsPDF, r, kopf = {}, opt = {}) {
    const doc = new JsPDF('l', 'mm', 'a4'), st = pdfStift(doc);
    const W = 297, H = 210, M = 12;
    const links = { align: 'left' };
    const bank = kopf.bank || kopf.profileName || 'Fensterbank';
    const seitenkopf = (titel) => {
        st.text(M, 14, titel, { ...links, fs: 16, fett: true });
        st.text(W - M, 12, [kopf.projectNumber, kopf.projectName, bank].filter(Boolean).join(' · '), { fs: 9, align: 'right', farbe: MATT });
        const mat = [kopf.materialType, kopf.materialSpec, kopf.materialThickness ? `${String(kopf.materialThickness).replace('.', ',')} mm` : '', kopf.materialColor].filter(Boolean).join(', ');
        st.text(W - M, 16.5, [mat, (opt.datum || new Date()).toLocaleDateString('de-DE')].filter(Boolean).join(' · '), { fs: 9, align: 'right', farbe: MATT });
        st.linie(M, 20, W - M, 20, { b: 0.5 });
    };

    // Seite 1: Plan
    seitenkopf('Fensterbank: Ausklinkplan');
    st.text(M, 26, `${r.stueck} Stück, Zuschnitt ${fmt(r.W)} × ${fmt(r.H)} mm`, { ...links, fs: 13, fett: true });
    st.text(M, 31.5, `${r.falz ? 'Ecken gefalzt' : 'Ecken gelötet'}, lichte Breite ${fmt(r.licht)}, Tiefe ${fmt(r.T)}, je Seite ${fmt(r.luft)} mm Luft, ohne Biegeabzug`, { ...links, fs: 9 });
    let lx = 168;
    const legende = (text, o) => { st.linie(lx, 26, lx + 9, 26, o); st.text(lx + 11, 26, text, { ...links, fs: 8 }); lx += 13 + st.breite(text, { fs: 8 }) + 3; };
    legende('schneiden', { b: 0.5 });
    legende('hoch kanten', { farbe: BLAU, b: 0.4, strich: STRICH_HOCH });
    legende('runter kanten', { farbe: BLAU, b: 0.4, strich: STRICH_RUNTER });
    if (r.falz) legende('Falte', { farbe: ROT, b: 0.6 });
    const hinweise = [...r.warnungen];
    if (opt.beispiel) hinweise.unshift('Achtung: Kantungen und Lappen sind Beispielwerte, noch nicht bestätigt.');
    if (!r.ok) hinweise.unshift('Eine Probe stimmt nicht. Diesen Plan nicht verwenden.');
    hinweise.forEach((t, i) => st.text(M, 37 + i * 4.4, t, { ...links, fs: 9, fett: true, farbe: ROT }));
    const y0 = 36 + hinweise.length * 4.4, schritte = arbeitsfolge(r), yS = H - 12 - schritte.length * 4.5;
    zeichnePlan(st, r, { x: M, y: y0, b: W - 2 * M, h: yS - 11 - y0 }, { fs: 8.5 });
    st.text(M, yS - 6, 'Arbeitsfolge (Vorschlag)', { ...links, fs: 9, fett: true });
    st.text(W - M, yS - 6, 'Eckbereiche vergrössert gezeichnet, es gelten die Zahlen.', { fs: 8, farbe: MATT, align: 'right' });
    schritte.forEach((t, i) => st.text(M, yS - 1 + i * 4.5, `${i + 1}. ${t}`, { ...links, fs: 9 }));

    // Seite 2: Ecken
    doc.addPage();
    const eb = eckBereich(r, 'hinten'), ev = eckBereich(r, 'vorne'), rand = 20;
    const platz = Math.min((W - 2 * M - 3 * rand) / (eb.x1 + ev.x1), 136 / Math.max(eb.y1 - eb.y0, ev.y1 - ev.y0));
    const s = platz >= 1 ? 1 : platz >= 0.5 ? 0.5 : 0.2;
    const massstab = s === 1 ? '1:1' : s === 0.5 ? '1:2' : '1:5';
    seitenkopf(`Linke Ecken ${massstab}`);
    st.text(M, 25.5, s === 1 ? 'In „Tatsächlicher Grösse“ (100 %) drucken und Kontrollmass nachmessen. Dann kann man die Ecken ausschneiden und falten.' : 'Die Ecken sind zu gross für 1:1 auf A4.', { ...links, fs: 9 });
    st.text(M, 30, 'Rechte Seite spiegelbildlich.', { ...links, fs: 9 });
    const xH = M + rand, xV = xH + eb.x1 * s + rand * 1.6, yE = 52;
    st.text(xH, 40, 'Hinten links (Fenster)', { ...links, fs: 11, fett: true });
    st.text(xV, 40, 'Vorne links (Tropfkante)', { ...links, fs: 11, fett: true });
    zeichneEcke(st, r, 'hinten', xH, yE, s, { fs: 8 });
    zeichneEcke(st, r, 'vorne', xV, yE, s, { fs: 8 });
    st.linie(M, H - 14, M + 100, H - 14, { b: 0.3 });
    [0, 100].forEach((v) => st.linie(M + v, H - 16, M + v, H - 12, { b: 0.3 }));
    st.text(M + 50, H - 17, 'Kontrollmass 100 mm', { fs: 8.5, fett: true });

    // Seite 3: Anreissen, Rechenweg, fertig gefaltet
    doc.addPage();
    seitenkopf('Anreissmasse und Rechenweg');
    const tabelle = (x, titel, zeilen) => {
        st.text(x, 28, titel, { ...links, fs: 10, fett: true });
        zeilen.forEach((a, i) => {
            st.text(x + 16, 34.5 + i * 5.6, fmt(a.mass), { fs: 11, fett: true, align: 'right' });
            st.text(x + 20, 34.5 + i * 5.6, a.namen.join(', '), { ...links, fs: 9 });
            st.linie(x, 37.3 + i * 5.6, x + 80, 37.3 + i * 5.6, { farbe: LINIE, b: 0.15 });
        });
        return 34.5 + zeilen.length * 5.6;
    };
    const yT = Math.max(tabelle(M, 'Von der linken Kante (mm)', r.anreissen.vonLinks), tabelle(M + 90, 'Von der hinteren Kante (mm)', r.anreissen.vonHinten));
    zeichneFertig(st, r, { x: M + 184, y: 28, b: 88, h: 60 }, { fs: 8 });
    st.text(M + 228, 93, 'Fertig gefaltet, Länge und Tiefe verkürzt', { fs: 8, farbe: MATT });
    let y = Math.max(yT, 95) + 7;
    const absatz = (titel, zeilen) => {
        st.text(M, y, titel, { ...links, fs: 10, fett: true }); y += 5.5;
        zeilen.forEach(([t, farbe]) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.splitTextToSize(pdfText(t), W - 2 * M).forEach((u) => { st.text(M, y, u, { ...links, fs: 9, farbe }); y += 4.6; }); });
        y += 3;
    };
    absatz('Rechenweg', r.rechenweg.map((t) => [t]));
    absatz('Proben', r.proben.map((p) => [`${p.ok ? 'OK' : 'FEHLER'}: ${p.name}`, p.ok ? GRUEN : ROT]));

    const n = doc.internal.getNumberOfPages();
    for (let i = 1; i <= n; i++) { doc.setPage(i); st.text(W - M, H - 6, `Seite ${i} von ${n}`, { fs: 8, farbe: MATT, align: 'right' }); }
    return doc;
}

export function pdfDateiname(kopf = {}, jetzt = new Date()) {
    const teil = (t) => String(t || '').trim().replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '-');
    const z = (v) => String(v).padStart(2, '0');
    return [teil(kopf.projectNumber), teil(kopf.bank || 'Fensterbank'), 'Ausklinkplan', `${jetzt.getFullYear()}-${z(jetzt.getMonth() + 1)}-${z(jetzt.getDate())}_${z(jetzt.getHours())}${z(jetzt.getMinutes())}`].filter(Boolean).join('_') + '.pdf';
}

// =============================================================================
// Modul
// =============================================================================

const STIL = `
.bank { display: grid; grid-template-columns: minmax(300px, 380px) minmax(0, 1fr); gap: 20px; align-items: start; color: var(--tinte); }
.bank * { box-sizing: border-box; }
.bank-karte { background: #fff; border: 1px solid var(--linie-2); border-radius: 10px; padding: 14px 16px; margin-bottom: 14px; }
.bank-karte h3 { margin: 0 0 10px; font-size: 1.05rem; color: var(--tinte); }
.bank-segment { display: flex; gap: 6px; flex-wrap: wrap; }
.bank-segment + h3 { margin-top: 16px; }
.bank-segment button { flex: 1 1 0; min-height: 48px; min-width: 88px; padding: 8px 10px; font: inherit; font-weight: 600; border: 2px solid var(--linie); background: var(--flaeche-2); color: var(--text-2); border-radius: 8px; cursor: pointer; }
.bank-segment button.aktiv { border-color: var(--haupt); background: var(--haupt-hell); color: var(--haupt-tief); }
.bank-felder { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; }
.bank-feld label { display: block; font-weight: 600; font-size: .95rem; color: var(--text-2); margin-bottom: 4px; }
.bank-in { display: flex; align-items: center; border: 1px solid var(--linie); border-radius: 8px; background: #fff; }
.bank-in:focus-within { border-color: var(--haupt); box-shadow: 0 0 0 2px var(--haupt-hell); }
.bank-in input { width: 100%; min-width: 0; min-height: 48px; padding: 8px 10px; font: inherit; font-size: 1.15rem; border: none; border-radius: 8px; background: transparent; text-align: right; }
.bank-in input:focus { outline: none; }
.bank-in span { padding-right: 10px; color: var(--matt); }
.bank-feld small { display: block; color: var(--matt); font-size: .84rem; margin-top: 3px; }
.bank-feld.falsch .bank-in { border-color: #c0281c; box-shadow: 0 0 0 2px #f5c6c0; }
.bank-text { color: var(--text-2); font-size: .95rem; margin: 10px 0 0; line-height: 1.4; }
.bank-knopf { width: 100%; min-height: 48px; margin-top: 12px; font: inherit; font-weight: 600; border: 2px solid var(--haupt); color: var(--haupt-tief); background: #fff; border-radius: 8px; cursor: pointer; }
.bank-meldung { border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; line-height: 1.4; background: var(--haupt-hell); color: var(--haupt-tief); }
.bank-meldung.warnung { background: #fdf3e3; color: #7d4510; }
.bank-meldung.fehler { background: #fdedec; color: #922b21; }
.bank-meldung p { margin: 0; } .bank-meldung p + p { margin-top: 6px; }
.bank-gross { font-size: 1.5rem; font-weight: 700; margin: 0 0 12px; }
.bank-gross small { display: block; font-size: .95rem; font-weight: 400; color: var(--text-2); }
.bank-bild { background: #fff; border: 1px solid var(--linie-2); border-radius: 10px; margin-top: 12px; overflow-x: auto; }
.bank-svg { display: block; width: 100%; height: auto; font-family: inherit; }
.bank-ecken { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; margin-top: 12px; }
.bank-ecken .bank-bild { margin: 0; padding: 12px; } .bank-ecken h3, .bank-tabelle h3 { margin: 0 0 6px; font-size: 1.05rem; }
.bank-legende { display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 12px 0 0; padding: 0; list-style: none; font-size: .95rem; }
.bank-legende li { display: flex; align-items: center; gap: 8px; } .bank-legende svg { width: 34px; height: 8px; }
.bank-tabelle { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin-top: 12px; }
.bank-tabelle table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.bank-tabelle td { padding: 10px 6px; border-bottom: 1px solid var(--linie-3); } .bank-tabelle td:first-child { font-size: 1.25rem; font-weight: 700; text-align: right; width: 90px; padding-right: 14px; }
.bank-liste { margin: 0; padding-left: 22px; line-height: 1.5; } .bank-liste li { margin-bottom: 4px; }
.bank-ok { color: var(--haupt-tief); } .bank-nein { color: #c0281c; font-weight: 700; }
@media (max-width: 900px) { .bank { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 700px) { .bank-plan .bank-svg { width: 640px; max-width: none; } .bank-karte { padding: 12px; } }
@media (max-width: 520px) { .bank-segment button { flex-basis: 40%; } }
`;

const vervollstaendige = (d) => ({
    v: 1,
    eingabe: { licht: '', tiefe: '', ...STANDARD, ...((d && d.eingabe) || {}) },
    bestaetigt: !!(d && d.bestaetigt),
    ansicht: { reiter: 'plan', ...((d && d.ansicht) || {}) }
});

function rechneDaten(d) {
    const fehlt = ['licht', 'tiefe'].filter((k) => leer(d.eingabe[k])).map((k) => FELDER[k][0]);
    if (fehlt.length) return { fehlt };
    try { return { r: rechne(d.eingabe) }; } catch (e) {
        if (e instanceof FensterbankFehler) return { fehler: e.message, feld: e.feld };
        throw e;
    }
}

export default {
    id: 'fensterbank',
    name: 'Fensterbank',
    version: '0.1.0',
    apiVersion: 1,
    author: 'Bastian',
    description: 'Ausklinkplan für Fensterbänke: Zuschnitt, Schnitte, Biegelinien und Falten, Ecken gefalzt oder gelötet, PDF mit Ecken 1:1.',

    register(api) {
        const esc = api.ui.esc;
        let daten = null, el = null, verbunden = false;

        const tab = api.ui.addTab({ id: 'plan', label: 'Fensterbank', shortLabel: 'Bank', title: 'Fensterbank rechnen und Ausklinkplan zeigen', docType: 'fensterbank', onShow: () => zeigen() });

        /** Neue Fensterbank: eigene übliche Masse, sonst Beispielwerte. */
        const neueDaten = (from) => {
            const eigene = api.settings.get('masse', null);
            const alt = from ? vervollstaendige(from) : null;
            const d = vervollstaendige({ eingabe: { ...(eigene || {}), ...(alt ? alt.eingabe : {}), licht: '', tiefe: '', stueck: 1 }, bestaetigt: alt ? alt.bestaetigt : !!eigene });
            return d;
        };

        api.documents.addType({
            id: 'fensterbank',
            name: 'Fensterbank',
            shortName: 'Fensterbank',
            description: 'Zuschnitt und Ausklinkplan, Ecken gefalzt oder gelötet.',
            icon: '▭',
            tileText: 'Zuschnitt, Ausklinken, Falten',
            image: '<svg viewBox="0 0 96 64" aria-hidden="true"><path d="M20 14h56v8h8v24h-10l-4 6H26l-4-6H12V22h8z"/><path class="kk" d="M20 22h56M20 44h56M20 22v22M76 22v22"/></svg>',
            mainTab: tab.key,
            coreTabs: ['cutlist'],
            hideCutlist: true,
            onNew: ({ from }) => {
                api.data.set(neueDaten(from));
                // Der Tab ist hier schon offen und zeigt noch die leeren Daten
                if (api.ui.currentTab() === tab.key) zeigen();
            },
            preview: (d) => {
                const { r } = d ? rechneDaten(vervollstaendige(d)) : {};
                if (!r) return { thumbnail: '', text: 'Noch keine Masse' };
                return { thumbnail: planSvg(r, 60, 34, 8, true), text: `${fmt(r.W)} × ${fmt(r.H)} mm` };
            },
            exports: { pdf: () => pdfErstellen() }
        });

        async function pdfErstellen() {
            const d = vervollstaendige(api.data.get()), erg = rechneDaten(d);
            if (!erg.r) { api.ui.toast(`PDF nicht möglich. ${erg.fehler || `Es fehlt noch: ${erg.fehlt.join(', ')}`}`, 'warning', 5000); return; }
            if (!api.libs.jsPDF) { api.ui.toast('Die PDF-Bibliothek ist nicht geladen. Ohne Internet geht das PDF noch nicht.', 'warning', 6000); return; }
            const projekt = api.project.get() || {};
            const eintrag = (api.documents.entries() || []).find((x) => x.active);
            const kopf = { ...projekt, bank: projekt.profileName || (eintrag ? `Fensterbank ${eintrag.nr}` : 'Fensterbank') };
            const jetzt = new Date();
            const doc = pdfFensterbank(api.libs.jsPDF, erg.r, kopf, { beispiel: !d.bestaetigt, datum: jetzt });
            await api.ui.saveFile(pdfDateiname(kopf, jetzt), doc.output('blob'), 'application/pdf');
        }

        api.on('document:loaded', () => { if (api.documents.current() === 'fensterbank' && api.ui.currentTab() === tab.key) zeigen(); });

        const speichern = () => api.data.set(daten);

        function zeigen() {
            daten = vervollstaendige(api.data.get());
            el = tab.container;
            el.innerHTML = `<style>${STIL}</style><div class="bank"><div class="bank-links"></div><div class="bank-rechts"></div></div>`;
            eingabeZeigen();
            ergebnisZeigen();
            if (!verbunden) { verbinden(); verbunden = true; }
        }

        const feld = (k) => `<div class="bank-feld" data-feld="${k}"><label for="bank-${k}">${esc(FELDER[k][0])}</label>
            <div class="bank-in"><input id="bank-${k}" data-k="${k}" type="text" inputmode="decimal" autocomplete="off" value="${esc(String(daten.eingabe[k] ?? '').replace('.', ','))}">${k === 'stueck' ? '' : '<span>mm</span>'}</div>
            ${FELDER[k][1] ? `<small>${esc(FELDER[k][1])}</small>` : ''}</div>`;
        const segment = (act, werte, aktiv) => `<div class="bank-segment">${werte.map(([w, t]) => `<button type="button" data-act="${act}" data-wert="${w}" class="${w === aktiv ? 'aktiv' : ''}" aria-pressed="${w === aktiv}">${esc(t)}</button>`).join('')}</div>`;

        function eingabeZeigen() {
            const e = daten.eingabe, falz = e.ausfuehrung !== 'loeten';
            const masse = ECKMASSE.filter((k) => !(k === 'lappen' && e.vorne !== 'lappen') && !(k === 'loetlappen' && falz));
            el.querySelector('.bank-links').innerHTML = `
                <div class="bank-karte"><h3>Masse</h3><div class="bank-felder">${['licht', 'tiefe', 'stueck'].map(feld).join('')}</div></div>
                <div class="bank-karte"><h3>Ecken</h3>${segment('ausfuehrung', [['falzen', 'Falzen (Alu)'], ['loeten', 'Löten (Titanzink)']], falz ? 'falzen' : 'loeten')}
                    <h3>Tropfkante seitlich</h3>${segment('vorne', [['lappen', 'Mit Lappen schliessen'], ['offen', 'Offen, ausgeklinkt']], e.vorne)}</div>
                <div class="bank-karte"><h3>Kantungen und Lappen</h3><div class="bank-felder">${masse.map(feld).join('')}</div>
                    <p class="bank-text">${daten.bestaetigt ? 'Das sind deine gespeicherten Masse. Änderungen gelten nur für diese Fensterbank, bis du sie wieder merkst.' : 'Das sind Beispielwerte. Trag deine Masse ein und tippe auf „Merken“. Dann stehen sie bei jeder neuen Fensterbank schon da.'}</p>
                    <button type="button" class="bank-knopf" data-act="merken">Als meine üblichen Masse merken</button></div>`;
        }

        function ergebnisZeigen() {
            const ziel = el.querySelector('.bank-rechts'), erg = rechneDaten(daten);
            el.querySelectorAll('.bank-feld').forEach((f) => f.classList.toggle('falsch', !!erg.feld && f.dataset.feld === erg.feld));
            if (erg.fehlt) { ziel.innerHTML = `<div class="bank-meldung">Bitte noch eingeben: <b>${erg.fehlt.map(esc).join(', ')}</b></div>`; return; }
            if (erg.fehler) { ziel.innerHTML = `<div class="bank-meldung fehler">${esc(erg.fehler)}</div>`; return; }
            const r = erg.r, reiter = daten.ansicht.reiter;
            const warn = [...(daten.bestaetigt ? [] : ['Kantungen und Lappen sind noch Beispielwerte.']), ...r.warnungen];
            ziel.innerHTML = `
                ${r.ok ? '' : '<div class="bank-meldung fehler">Eine Probe stimmt nicht. Bitte diesen Plan nicht verwenden.</div>'}
                ${warn.length ? `<div class="bank-meldung warnung">${warn.map((t) => `<p>${esc(t)}</p>`).join('')}</div>` : ''}
                <p class="bank-gross">Zuschnitt ${fmt(r.W)} × ${fmt(r.H)} mm<small>${r.stueck} Stück, fertige Breite ${fmt(r.B)} mm</small></p>
                ${segment('reiter', [['plan', 'Plan'], ['ecken', 'Ecken'], ['fertig', 'Gefaltet'], ['weg', 'Rechenweg']], reiter)}
                ${ansicht(r, reiter)}`;
        }

        const legende = (r) => {
            const l = (t, farbe, b, strich) => `<li><svg viewBox="0 0 34 8" aria-hidden="true"><path d="M0 4h34" stroke="rgb(${farbe})" stroke-width="${b}"${strich ? ` stroke-dasharray="${strich}"` : ''}/></svg>${t}</li>`;
            return `<ul class="bank-legende">${l('Schneiden', DUNKEL, 3)}${l('Hoch kanten', BLAU, 2.5, '9 5')}${l('Runter kanten', BLAU, 2.5, '3 4')}${r.falz ? l('Falte, nicht einschneiden', ROT, 3) : ''}</ul>`;
        };

        function ansicht(r, reiter) {
            const liste = (titel, l) => `<div class="bank-karte" style="margin:0"><h3>${titel}</h3><table>${l.map((a) => `<tr><td>${fmt(a.mass)}</td><td>${esc(a.namen.join(', '))}</td></tr>`).join('')}</table></div>`;
            if (reiter === 'ecken') {
                const ecke = (welche, titel) => {
                    const k = eckBereich(r, welche), b = 120, s = Math.min((b - 26) / k.x1, 100 / (k.y1 - k.y0)), hh = (k.y1 - k.y0) * s + 16, st = svgStift();
                    zeichneEcke(st, r, welche, 22, welche === 'hinten' ? 12 : 3, s, { fs: 11 });
                    return `<div class="bank-bild"><h3>${titel}</h3>${svgRahmen(st, b, hh, titel)}</div>`;
                };
                return `${legende(r)}<div class="bank-ecken">${ecke('hinten', 'Hinten links (Fenster)')}${ecke('vorne', 'Vorne links (Tropfkante)')}</div><p class="bank-text">Rechte Seite spiegelbildlich. Im PDF sind die Ecken in Originalgrösse, zum Ausschneiden und Falten.</p>`;
            }
            if (reiter === 'fertig') {
                const st = svgStift();
                zeichneFertig(st, r, { x: 6, y: 6, b: 188, h: 108 }, { fs: 14 });
                return `<div class="bank-bild">${svgRahmen(st, 200, 120, 'Fertig gefaltete Fensterbank')}</div><p class="bank-text">Länge und Tiefe verkürzt, damit man die Ecken sieht. Grün: Seite und Putzkante. ${r.falz ? 'Orange: Lappen. Die hinteren Ecken liegen umgelegt hinter der Aufkantung.' : r.zu || r.q ? 'Orange: Lappen.' : ''}</p>
                    <div class="bank-karte" style="margin:12px 0 0"><h3>Arbeitsfolge (Vorschlag)</h3><ol class="bank-liste">${arbeitsfolge(r).map((t) => `<li>${esc(t)}</li>`).join('')}</ol></div>`;
            }
            if (reiter === 'weg') {
                return `<div class="bank-karte" style="margin:12px 0 0"><h3>Rechenweg</h3><ol class="bank-liste">${r.rechenweg.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
                    <h3 style="margin-top:16px">Proben</h3><ul class="bank-liste">${r.proben.map((p) => `<li class="${p.ok ? 'bank-ok' : 'bank-nein'}">${p.ok ? '✓' : '✗'} ${esc(p.name)}</li>`).join('')}</ul></div>`;
            }
            return `${legende(r)}<div class="bank-bild bank-plan">${planSvg(r, 200, 140, 11)}</div><p class="bank-text">Eckbereiche vergrössert gezeichnet, es gelten die Zahlen.</p>
                <div class="bank-tabelle">${liste('Anreissen von links (mm)', r.anreissen.vonLinks)}${liste('Anreissen von hinten (mm)', r.anreissen.vonHinten)}</div>`;
        }

        function verbinden() {
            el.addEventListener('input', (ev) => {
                const k = ev.target.dataset && ev.target.dataset.k;
                if (!k) return;
                daten.eingabe[k] = ev.target.value;
                speichern();
                ergebnisZeigen();
            });
            el.addEventListener('click', (ev) => {
                const k = ev.target.closest('[data-act]');
                if (!k) return;
                const { act, wert } = k.dataset;
                if (act === 'reiter') { daten.ansicht.reiter = wert; speichern(); ergebnisZeigen(); return; }
                if (act === 'merken') {
                    const erg = rechneDaten({ eingabe: { ...daten.eingabe, licht: 5000, tiefe: 2000, stueck: 1 } });
                    if (!erg.r) { api.ui.toast(erg.fehler, 'warning', 5000); return; }
                    api.settings.set('masse', Object.fromEntries([...ECKMASSE, 'ausfuehrung', 'vorne'].map((x) => [x, daten.eingabe[x]])));
                    daten.bestaetigt = true;
                    api.ui.toast('Gemerkt. Neue Fensterbänke beginnen mit diesen Massen.', 'info', 3500);
                } else daten.eingabe[act] = wert;
                speichern();
                eingabeZeigen();
                ergebnisZeigen();
            });
        }
    }
};

function planSvg(r, b, h, fs, nurForm = false) {
    const st = svgStift();
    zeichnePlan(st, r, { x: 2, y: 2, b: b - 4, h: h - 4 }, { fs, nurForm });
    return svgRahmen(st, b, h, 'Ausklinkplan der Fensterbank');
}
