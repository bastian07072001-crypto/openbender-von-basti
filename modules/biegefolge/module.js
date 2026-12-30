/**
 * Modul Biegefolge – Biegereihenfolge für die Handabkantbank
 * (Schwenkbiegemaschine ohne Hinteranschlag).
 *
 * Festlegungen (Bastian, 30.11.2026):
 * - Biegelinien werden angerissen und an die Biegekante (Vorderkante der
 *   Oberwange) gelegt. Anrissmasse = Summe der Schenkel wie die Abwicklung
 *   von OpenBender (auf ganze mm gerundete Schenkel).
 * - Winkel an der Bank = 180° − Innenwinkel (so weit schwenkt die Biegewange).
 * - Die Bank schafft höchstens 136° (Standard, Einstellung wie die Winkel-
 *   anzeige, Bastian 30.11.). Umschläge: so weit wie möglich
 *   vorbiegen, dann zudrücken. Rückfederung wird nicht eingerechnet.
 * - Sichtseite je Profil festlegbar.
 *
 * Modell der Bank (Seitenansicht, y nach oben, x nach vorne zum Bediener):
 * Biegekante im Nullpunkt, Tisch/Unterwange hinten (x < 0, y < 0),
 * Oberwange hinten oben, Vorderfläche um den grössten Biegewinkel geneigt,
 * Biegewange vorne (x > 0), schwenkt den vorderen Teil nach oben.
 * Die Rechnung steht oben als reine Funktionen (getestet in tests/biegefolge).
 */

export const STANDARD = Object.freeze({ maxWinkel: 136 }); // wie DEFAULTS.maxBend in js/utils/AngleMode.js

const UMSCHLAG_OEFFNUNG = 18;   // wie Profile.js: Öffnung ≤ 18° = Umschlag
const GERADE = 0.5;             // unter 0,5° Richtungsänderung keine Biegung
const TOL = 0.5;                // mm, Toleranz für die Lageprüfung
// Hinten auf dem Tisch darf kein Schenkel nach unten zeigen (Bastian 30.11.2026).
// Ausnahme: kurze Kantung weit hinten, die hinter dem Tisch überhängt.
const TISCH_TIEFE = 300;        // mm hinter der Biegekante, Annahme bis die Masse der Bank da sind
const UEBERHANG_MAX = 20;       // mm, so tief darf eine Kantung hinten überhängen
// Biegewange vorne 15 mm breit (Bastian 30.11.2026): Schenkel, die weiter vorne
// nach unten zeigen, hängen vor der Wange herunter und gehen.
const WANGE_BREITE = 15;
const ZEICHEN_UMSCHLAG = 172;   // Umschlag in Skizzen leicht offen zeichnen
const SUCHE_GRENZE = 20000;     // höchstens so viele Schritte beim Suchen der Reihenfolge

const RAD = Math.PI / 180;
const summe = (a) => a.reduce((s, x) => s + x, 0);
const abstand = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
const normWinkel = (w) => { while (w > 180) w -= 360; while (w <= -180) w += 360; return w; };
const drehe = (p, w) => ({ x: p.x * Math.cos(w) - p.y * Math.sin(w), y: p.x * Math.sin(w) + p.y * Math.cos(w) });

/** Zahl deutsch: ganze Zahl oder eine Nachkommastelle */
export function fmt(z, stellen = 1) {
    const f = 10 ** stellen;
    const r = Math.round(z * f) / f;
    const t = Number.isInteger(r) ? String(r) : r.toFixed(stellen).replace(/0+$/, '');
    return t.replace('.', ',').replace(/^-0$/, '0');
}

// --- Rechnung ---------------------------------------------------------------

/**
 * Profil (wie api.profile.get(), Bildschirm-Koordinaten y nach unten) als
 * Kette von Kante A nach Kante B. Kante A ist das Ende mit dem kleineren
 * Punkt-Index (bleibt beim Bearbeiten gleich).
 * Liefert { punkte (y nach oben), idx, laengen, hinten, conical } oder { fehler, text }.
 */
export function kette(profil) {
    const pts = (profil && profil.points) || [];
    const segs = ((profil && profil.segments) || []).filter((s) => pts[s.startIndex] && pts[s.endIndex] && s.startIndex !== s.endIndex);
    if (!segs.length) return { fehler: 'leer', text: 'Noch kein Profil gezeichnet.' };
    const nachbarn = new Map();
    segs.forEach((s, si) => {
        for (const [a, b] of [[s.startIndex, s.endIndex], [s.endIndex, s.startIndex]]) {
            if (!nachbarn.has(a)) nachbarn.set(a, []);
            nachbarn.get(a).push({ si, b });
        }
    });
    for (const l of nachbarn.values()) {
        if (l.length > 2) return { fehler: 'verzweigt', text: 'Das Profil hat eine Abzweigung. Die Biegefolge geht nur für Profile aus einem Stück ohne Abzweigung.' };
    }
    const enden = [...nachbarn].filter(([, l]) => l.length === 1).map(([i]) => i).sort((a, b) => a - b);
    if (!enden.length) return { fehler: 'geschlossen', text: 'Das Profil ist geschlossen. Die Biegefolge braucht zwei freie Blechkanten.' };
    const idx = [enden[0]];
    const folge = [];
    const benutzt = new Set();
    for (let akt = enden[0]; ;) {
        const n = nachbarn.get(akt).find((x) => !benutzt.has(x.si));
        if (!n) break;
        benutzt.add(n.si);
        folge.push(n.si);
        idx.push(n.b);
        akt = n.b;
    }
    if (benutzt.size !== segs.length) return { fehler: 'getrennt', text: 'Das Profil besteht aus mehreren getrennten Teilen.' };
    const punkte = idx.map((i) => ({ x: pts[i].x, y: -pts[i].y }));
    const laengen = folge.map((si, k) => abstand(punkte[k], punkte[k + 1]));
    if (laengen.some((l) => l < 1e-6)) return { fehler: 'null', text: 'Das Profil hat einen Schenkel mit Länge 0.' };
    const conical = !!(profil && profil.conical);
    const hinten = conical ? folge.map((si, k) => {
        const b = segs[si].backLength;
        return Number.isFinite(b) && b > 0 ? b : laengen[k];
    }) : null;
    return { punkte, idx, laengen, hinten, conical };
}

/**
 * Biegungen der Kette mit Anrissmassen. Linie 1 ist die Biegung nächst Kante A.
 * turn: Richtungsänderung (Grad, + = links herum in y-nach-oben),
 * bank: Winkel an der Bank (= 180° − Innenwinkel).
 */
export function biegungen(k, opt = {}) {
    const max = opt.maxWinkel ?? STANDARD.maxWinkel;
    const n = k.laengen.length;
    const r = k.laengen.map(Math.round);
    const rh = k.hinten ? k.hinten.map(Math.round) : null;
    const gesamt = summe(r);
    const gesamtH = rh ? summe(rh) : gesamt;
    const richtung = k.laengen.map((_, i) => Math.atan2(k.punkte[i + 1].y - k.punkte[i].y, k.punkte[i + 1].x - k.punkte[i].x) / RAD);
    const liste = [];
    let s = 0;
    let sh = 0;
    for (let v = 1; v < n; v++) {
        s += r[v - 1];
        sh += rh ? rh[v - 1] : r[v - 1];
        const turn = normWinkel(richtung[v] - richtung[v - 1]);
        const bank = Math.abs(turn);
        if (bank < GERADE) continue;
        const umschlag = 180 - bank <= UMSCHLAG_OEFFNUNG;
        liste.push({
            vertex: v, turn, bank, innen: 180 - bank, umschlag,
            ziel: umschlag ? 180 : bank,
            ueberMax: !umschlag && bank > max + 0.05,
            abA: s, abB: gesamt - s,
            abAhinten: sh, abBhinten: gesamtH - sh
        });
    }
    liste.forEach((b, i) => { b.linie = i + 1; });
    return { liste, gesamt, gesamtH, schenkel: r, schenkelHinten: rh };
}

/** Punkte der Kette mit den Winkeln (Map vertex → turn), Start im Nullpunkt nach rechts */
export function form(k, winkel) {
    const p = [{ x: 0, y: 0 }];
    let dir = 0;
    k.laengen.forEach((l, i) => {
        if (i > 0) dir += (winkel.get(i) || 0) * RAD;
        const q = p[i];
        p.push({ x: q.x + l * Math.cos(dir), y: q.y + l * Math.sin(dir) });
    });
    return p;
}

/**
 * Lage des Blechs für eine Biegung: Linie an der Biegekante, Teil der Seite
 * `vorne` ('A' oder 'B') liegt vorne auf der Biegewange. Die Innenseite der
 * Biegung liegt immer oben (die Wange biegt nach oben).
 * Liefert Punkte in Bank-Koordinaten vor und nach dem Biegen und die Warnungen.
 */
export function lage(k, b, winkel, vorne, opt = {}) {
    const max = opt.maxWinkel ?? STANDARD.maxWinkel;
    const P = form(k, winkel);
    const v = b.vertex;
    const n = k.laengen.length;
    const o = P[v];
    const ziel = vorne === 'B' ? P[v + 1] : P[v - 1];
    const L = abstand(o, ziel);
    const ux = (ziel.x - o.x) / L;
    const uy = (ziel.y - o.y) / L;
    const innenOben = vorne === 'B' ? b.turn > 0 : b.turn < 0;
    const sp = innenOben ? 1 : -1;
    const vorher = P.map((p) => {
        const dx = p.x - o.x;
        const dy = p.y - o.y;
        return { x: dx * ux + dy * uy, y: sp * (-dx * uy + dy * ux) };
    });
    // Schenkel j verbindet Punkt j und j+1
    const istVorne = (j) => (vorne === 'B' ? j >= v : j < v);
    const dreh = Math.min(b.ziel, max) * RAD;
    const nachher = vorher.map((p, i) => {
        const vorn = vorne === 'B' ? i >= v : i <= v;
        return vorn ? drehe(p, dreh) : p;
    });

    // Prüfpunkte entlang der Schenkel
    const proben = (pts, auswahl) => {
        const out = [];
        for (let j = 0; j < n; j++) {
            if (!auswahl(j)) continue;
            const a = pts[j];
            const c = pts[j + 1];
            const m = Math.max(2, Math.ceil(k.laengen[j] / 5));
            for (let t = 0; t <= m; t++) out.push({ x: a.x + (c.x - a.x) * t / m, y: a.y + (c.y - a.y) * t / m });
        }
        return out;
    };
    const hintenVor = proben(vorher, (j) => !istVorne(j));
    const vorneVor = proben(vorher, istVorne);
    const vorneNach = proben(nachher, istVorne);

    const warnungen = [];
    const treffer = [];
    const unten = hintenVor.filter((p) => p.y < -TOL);
    if (unten.length) {
        const tief = Math.max(...unten.map((p) => -p.y));
        const nah = Math.min(...unten.map((p) => -p.x));
        if (nah >= TISCH_TIEFE && tief <= UEBERHANG_MAX) {
            warnungen.push({ art: 'tisch', stufe: 'pruefen', text: `Hinten hängt eine Kantung ${fmt(tief, 0)} mm nach unten über (${fmt(nah, 0)} mm hinter der Biegekante). Liegt sie hinter dem Tisch?` });
        } else {
            warnungen.push({ art: 'tisch', stufe: 'kollision', text: `Geht nicht: Hinten zeigt ein Schenkel ${fmt(tief, 0)} mm nach unten in den Tisch (${fmt(nah, 0)} mm hinter der Biegekante).` });
            treffer.push(...unten);
        }
    }
    const hoch = hintenVor.filter((p) => p.y > TOL);
    if (hoch.length) {
        const h = Math.max(...hoch.map((p) => p.y));
        const nah = Math.min(...hoch.map((p) => -p.x));
        warnungen.push({ art: 'oberwange-hinten', stufe: 'pruefen', text: `Unter der Oberwange steht ein Schenkel ${fmt(h, 0)} mm hoch, ${fmt(nah, 0)} mm hinter der Biegekante. Passt er in die Oberwange?` });
    }
    const wange = vorneVor.filter((p) => p.y < -TOL && p.x < WANGE_BREITE);
    if (wange.length) {
        const tief = Math.max(...wange.map((p) => -p.y));
        const nah = Math.min(...wange.map((p) => p.x));
        warnungen.push({ art: 'wange', stufe: 'kollision', text: `Geht nicht: Vorne zeigt ein Schenkel ${fmt(tief, 0)} mm nach unten in die Biegewange (${fmt(nah, 0)} mm vor der Biegekante, Wange ${WANGE_BREITE} mm breit).` });
        treffer.push(...wange);
    }
    const grenze = (max + 0.5) * RAD;
    const stoss = vorneNach.filter((p) => p.y > TOL && Math.atan2(p.y, p.x) > grenze);
    if (stoss.length) {
        warnungen.push({ art: 'oberwange', stufe: 'kollision', text: 'Beim Hochschwenken schlägt das Blech an die Oberwange.' });
        treffer.push(...stoss);
    }
    if (b.ueberMax) {
        warnungen.push({ art: 'winkel', stufe: 'pruefen', text: `Die Bank schafft nur ${fmt(max)}°. Auf ${fmt(max)}° biegen und auf ${fmt(b.bank)}° nachdrücken.` });
    }
    const laengeVorne = summe(k.laengen.filter((_, j) => istVorne(j)));
    const punkte = 100 * warnungen.filter((w) => w.stufe === 'kollision').length + 10 * warnungen.filter((w) => w.stufe === 'pruefen').length;
    return {
        vorne, oben: b.turn > 0 ? 'L' : 'R', spiegel: sp,
        vorher, nachher, warnungen, treffer, punkte,
        anteilVorne: laengeVorne / summe(k.laengen)
    };
}

/** Bessere der beiden Lagen (weniger Warnungen, dann kürzerer Teil vorne) */
function besteLage(k, b, winkel, opt) {
    const a = lage(k, b, winkel, 'A', opt);
    const c = lage(k, b, winkel, 'B', opt);
    const wert = (x) => x.punkte + x.anteilVorne;
    return wert(a) <= wert(c) ? a : c;
}

/**
 * Vorschlag für die Reihenfolge: zuerst die Umschläge, dann von aussen nach
 * innen; unter allen Reihenfolgen die mit den wenigsten Warnungen (bei
 * Gleichstand die zuerst gefundene, also die nach dieser Regel). Geht es mit
 * Umschlag zuerst nicht ohne Kollision, darf ein Umschlag auch später kommen.
 */
export function vorschlag(k, liste, opt = {}) {
    const nahEnde = (b) => Math.min(b.abA, b.abB);
    const sortiert = [...liste].sort((x, y) => (y.umschlag - x.umschlag) || (nahEnde(x) - nahEnde(y)) || (x.linie - y.linie));
    let beste = null;
    let besteWert = Infinity;
    let knoten = 0;
    const winkel = new Map();
    const suche = (folge, rest, wert) => {
        if (wert >= besteWert) return;
        if (!rest.length) { beste = folge.slice(); besteWert = wert; return; }
        if (knoten > SUCHE_GRENZE) return;
        // Umschläge möglichst zuerst: kleiner Abzug, wenn vorher eine andere Biegung kommt
        const offenUmschlag = rest.some((b) => b.umschlag);
        for (const b of rest) {
            knoten++;
            const l = besteLage(k, b, winkel, opt);
            winkel.set(b.vertex, Math.sign(b.turn) * b.ziel);
            folge.push(b);
            suche(folge, rest.filter((x) => x !== b), wert + l.punkte + (offenUmschlag && !b.umschlag ? 1 : 0));
            folge.pop();
            winkel.delete(b.vertex);
        }
    };
    suche([], sortiert, 0);
    return (beste || sortiert).map((b) => b.linie);
}

/** Gespeicherte Reihenfolge gültig? (genau die Linien des Profils, jede einmal) */
export function reihenfolgeGueltig(reihenfolge, liste) {
    if (!Array.isArray(reihenfolge) || reihenfolge.length !== liste.length) return false;
    const soll = new Set(liste.map((b) => b.linie));
    return new Set(reihenfolge).size === reihenfolge.length && reihenfolge.every((l) => soll.has(l));
}

/**
 * Ganzer Plan. opt: { maxWinkel, reihenfolge?: [Linie], lage?: { Linie: 'A'|'B' } }
 * Liefert { fehler } oder { kette, biegung, schritte, vonHand }.
 */
export function planen(profil, opt = {}) {
    const k = kette(profil);
    if (k.fehler) return { fehler: k.fehler, text: k.text };
    const bg = biegungen(k, opt);
    if (!bg.liste.length) return { kette: k, biegung: bg, schritte: [], vonHand: false };
    const vonHand = reihenfolgeGueltig(opt.reihenfolge, bg.liste);
    const folge = vonHand ? opt.reihenfolge : vorschlag(k, bg.liste, opt);
    const festLage = opt.lage || {};
    const winkel = new Map();
    const schritte = [];
    folge.forEach((linie, i) => {
        const b = bg.liste.find((x) => x.linie === linie);
        const fest = festLage[linie] === 'A' || festLage[linie] === 'B' ? festLage[linie] : null;
        const l = fest ? lage(k, b, winkel, fest, opt) : besteLage(k, b, winkel, opt);
        const vor = schritte[i - 1];
        schritte.push({
            nr: i + 1, biegung: b, ...l,
            lageVonHand: !!fest,
            wenden: !!vor && vor.oben !== l.oben,
            drehen: !!vor && vor.vorne !== l.vorne,
            winkelVorher: new Map(winkel)
        });
        winkel.set(b.vertex, Math.sign(b.turn) * b.ziel);
    });
    return { kette: k, biegung: bg, schritte, vonHand };
}

// --- Skizzen ------------------------------------------------------------------
// Jede Skizze ist eine „Szene“ in SVG-Koordinaten (y nach unten): { box, teile }.
// Daraus entsteht das SVG im Tab und die Zeichnung im PDF (gleiche Geometrie).
// teile: { t: 'linie', pts, farbe, breite (px), strich?: [a, b] (px) }
//        { t: 'flaeche', pts, fill, rand?, breite?, strich? }
//        { t: 'kreis', x, y, r, fill, rand?, breite? }
//        { t: 'text', x, y, s, fs, anker ('start'|'middle'|'end'), farbe, halo? }

const FARBE = { blech: '#2c3e50', nachher: '#2471a3', sicht: '#e67e22', maschine: '#aab7b8', tisch: '#d5dbdb', wange: '#d6eaf8', maschineRand: '#7f8c8d', rot: '#c0392b', text: '#34495e', grau: '#7f8c8d' };

/** Punkt in SVG-Richtung (y gespiegelt) */
const sv = (p) => ({ x: p.x, y: -p.y });

/** Linienzug um d seitlich versetzt (seite +1 = links der Laufrichtung), je Schenkel einzeln */
function versatz(pts, d, seite) {
    const out = [];
    for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i];
        const c = pts[i + 1];
        const l = abstand(a, c) || 1;
        const nx = -(c.y - a.y) / l * d * seite;
        const ny = (c.x - a.x) / l * d * seite;
        out.push([{ x: a.x + nx, y: a.y + ny }, { x: c.x + nx, y: c.y + ny }]);
    }
    return out;
}

/** Winkel für Skizzen: geschlossene Umschläge leicht offen */
function zeichenWinkel(winkel) {
    const w = new Map();
    winkel.forEach((t, v) => w.set(v, Math.abs(t) >= 179.9 ? Math.sign(t) * ZEICHEN_UMSCHLAG : t));
    return w;
}

/** Rahmen um Punkte (y nach oben gerechnet) in SVG-Koordinaten */
function rahmen(pts, rand) {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => -p.y);
    const x0 = Math.min(...xs) - rand;
    const y0 = Math.min(...ys) - rand;
    return { x0, y0, w: Math.max(...xs) - Math.min(...xs) + 2 * rand, h: Math.max(...ys) - Math.min(...ys) + 2 * rand };
}

/** Fertiges Profil wie gezeichnet: Kanten A/B, Linien-Nummern, Seiten I / II und Sichtseite */
export function szeneProfil(plan, sicht) {
    const k = plan.kette;
    const p = k.punkte;
    const rb = rahmen(p, 1);
    const S = Math.max(rb.w, rb.h, 40);
    const box = rahmen(p, S * 0.16);
    const fs = S * 0.055;
    const teile = [];
    if (sicht === 'L' || sicht === 'R') {
        versatz(p, S * 0.018, sicht === 'L' ? 1 : -1).forEach(([a, c]) => teile.push({ t: 'linie', pts: [sv(a), sv(c)], farbe: FARBE.sicht, breite: 5 }));
    }
    teile.push({ t: 'linie', pts: p.map(sv), farbe: FARBE.blech, breite: 2.5 });
    // Seiten I und II am längsten Schenkel
    const j = k.laengen.indexOf(Math.max(...k.laengen));
    const a = p[j];
    const c = p[j + 1];
    const l = k.laengen[j];
    const m = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
    const nx = -(c.y - a.y) / l;
    const ny = (c.x - a.x) / l;
    [[1, 'I', 'L'], [-1, 'II', 'R']].forEach(([seite, z, name]) => {
        const q = { x: m.x + nx * seite * S * 0.08, y: m.y + ny * seite * S * 0.08 };
        teile.push({ t: 'text', x: q.x, y: -q.y + fs * 0.35, s: z, fs: fs * 1.05, anker: 'middle', farbe: sicht === name ? FARBE.sicht : FARBE.text, halo: true });
    });
    // Kanten
    const kante = (pt, nb, txt) => {
        const dx = pt.x - nb.x;
        const dy = pt.y - nb.y;
        const ll = Math.hypot(dx, dy) || 1;
        const q = { x: pt.x + dx / ll * fs * 1.3, y: pt.y + dy / ll * fs * 1.3 };
        teile.push({ t: 'kreis', x: pt.x, y: -pt.y, r: fs * 0.22, fill: FARBE.blech },
            { t: 'text', x: q.x, y: -q.y + fs * 0.35, s: txt, fs, anker: 'middle', farbe: FARBE.text, halo: true });
    };
    kante(p[0], p[1], 'A');
    kante(p[p.length - 1], p[p.length - 2], 'B');
    // Linien-Nummern an den Biegungen
    plan.biegung.liste.forEach((b) => {
        const q = p[b.vertex];
        const d1 = p[b.vertex - 1];
        const d2 = p[b.vertex + 1];
        const ax = (d1.x - q.x) / abstand(q, d1) + (d2.x - q.x) / abstand(q, d2);
        const ay = (d1.y - q.y) / abstand(q, d1) + (d2.y - q.y) / abstand(q, d2);
        const al = Math.hypot(ax, ay);
        const ox = al > 1e-6 ? -ax / al : -(d2.y - q.y) / abstand(q, d2);
        const oy = al > 1e-6 ? -ay / al : (d2.x - q.x) / abstand(q, d2);
        const t = { x: q.x + ox * fs * 1.1, y: q.y + oy * fs * 1.1 };
        teile.push({ t: 'kreis', x: t.x, y: -t.y, r: fs * 0.62, fill: '#ffffff', rand: FARBE.nachher, breite: 1.2 },
            { t: 'text', x: t.x, y: -t.y + fs * 0.33, s: String(b.linie), fs: fs * 0.9, anker: 'middle', farbe: FARBE.nachher });
    });
    return { box, teile };
}

/** Seitenansicht eines Schritts: Blech in der Bank vor (dunkel) und nach dem Biegen (blau) */
export function szeneSchritt(plan, schritt, sicht, opt = {}) {
    const max = opt.maxWinkel ?? STANDARD.maxWinkel;
    const k = plan.kette;
    const b = schritt.biegung;
    // gleiche Lage, aber mit leicht offenen Umschlägen gezeichnet
    const z = lage(k, b, zeichenWinkel(schritt.winkelVorher), schritt.vorne, { maxWinkel: max });
    const vor = z.vorher;
    const nach = z.nachher;
    // Bildausschnitt: vorderer Teil ganz, hinten nur der Bereich nahe der Biegekante
    const istVorn = (i) => (schritt.vorne === 'B' ? i >= b.vertex : i <= b.vertex);
    const vorn = [];
    vor.forEach((p, i) => { if (istVorn(i)) vorn.push(p, nach[i]); });
    const weite = Math.max(30, ...vorn.map((p) => Math.hypot(p.x, p.y)));
    const R = Math.max(weite * 2, 60);
    const hinten = [];
    vor.forEach((p, i) => {
        if (istVorn(i)) return;
        const d = Math.hypot(p.x, p.y);
        if (d <= R || (Math.abs(p.y) > TOL && d <= 2.5 * R)) hinten.push(p);
    });
    if (vor.some((p, i) => !istVorn(i) && Math.hypot(p.x, p.y) > R)) hinten.push({ x: -R, y: 0 });
    const alle = [...vorn, ...hinten, { x: 0, y: 0 }];
    const rb = rahmen(alle, 1);
    const S = Math.max(rb.w, rb.h, 60);
    // Maschine (schematisch, Grösse aus der Skizze)
    const oh = S * 0.3;
    const ot = S * 0.42;
    const tisch = S * 0.08;
    const wl = Math.max(WANGE_BREITE, S * 0.04); // Biegewange in echter Breite
    const wd = S * 0.07;
    const fx = oh / Math.tan(max * RAD);
    const spalt = S * 0.012;
    const oberwange = [{ x: 0, y: spalt }, { x: fx, y: oh }, { x: -ot, y: oh }, { x: -ot, y: spalt }];
    const wangeVor = [{ x: 0, y: -spalt }, { x: wl, y: -spalt }, { x: wl, y: -spalt - wd }, { x: 0, y: -spalt - wd }];
    const dreh = Math.min(b.ziel, max) * RAD;
    const wangeNach = wangeVor.map((p) => drehe(p, dreh));
    const box = rahmen([...alle, ...oberwange, ...wangeVor, ...wangeNach], S * 0.06);
    const fs = S * 0.05;
    // Tisch bis an den Bildrand
    const tx = Math.min(-ot, box.x0);
    const tischP = [{ x: 0, y: -spalt }, { x: tx, y: -spalt }, { x: tx, y: -spalt - tisch }, { x: 0, y: -spalt - tisch }];
    const teile = [
        { t: 'flaeche', pts: tischP.map(sv), fill: FARBE.tisch },
        { t: 'flaeche', pts: oberwange.map(sv), fill: FARBE.maschine, rand: FARBE.maschineRand, breite: 1 },
        { t: 'flaeche', pts: wangeVor.map(sv), fill: FARBE.wange, rand: '#85929e', breite: 1 },
        { t: 'flaeche', pts: wangeNach.map(sv), fill: null, rand: FARBE.maschineRand, breite: 1, strich: [4, 3] }
    ];
    // Schwenkbogen mit Pfeil
    const rr = Math.min(Math.max(...vor.map((p) => p.x), S * 0.22), S * 0.22);
    const n = Math.max(8, Math.ceil(dreh / (5 * RAD)));
    const bogen = [];
    for (let i = 0; i <= n; i++) bogen.push(sv(drehe({ x: rr, y: 0 }, dreh * i / n)));
    teile.push({ t: 'linie', pts: bogen, farbe: FARBE.nachher, breite: 1.5 });
    const spitze = drehe({ x: rr, y: 0 }, dreh);
    const tang = { x: -Math.sin(dreh), y: Math.cos(dreh) };
    const quer = { x: Math.cos(dreh), y: Math.sin(dreh) };
    const pl = S * 0.035;
    teile.push({ t: 'flaeche', fill: FARBE.nachher, pts: [spitze,
        { x: spitze.x - tang.x * pl + quer.x * pl * 0.45, y: spitze.y - tang.y * pl + quer.y * pl * 0.45 },
        { x: spitze.x - tang.x * pl - quer.x * pl * 0.45, y: spitze.y - tang.y * pl - quer.y * pl * 0.45 }].map(sv) });
    // Sichtseite am Blech vorher
    if (sicht === 'L' || sicht === 'R') {
        const seite = (sicht === 'L' ? 1 : -1) * z.spiegel;
        versatz(vor, S * 0.016, seite).forEach(([a, c]) => teile.push({ t: 'linie', pts: [sv(a), sv(c)], farbe: FARBE.sicht, breite: 4 }));
    }
    // vorderer Teil nach dem Biegen, dann Blech vorher
    teile.push({ t: 'linie', pts: vor.map((_, i) => i).filter(istVorn).map((i) => sv(nach[i])), farbe: FARBE.nachher, breite: 2.5, strich: [7, 4] });
    teile.push({ t: 'linie', pts: vor.map(sv), farbe: FARBE.blech, breite: 3 });
    // Kollisionspunkte
    schritt.treffer.slice(0, 60).forEach((p) => teile.push({ t: 'kreis', x: p.x, y: -p.y, r: S * 0.008, fill: FARBE.rot }));
    // Kante A markieren (ausserhalb des Bilds: am Rand mit Pfeil)
    const kA = vor[0];
    const imRahmen = kA.x >= box.x0 && kA.x <= box.x0 + box.w && -kA.y >= box.y0 && -kA.y <= box.y0 + box.h;
    if (imRahmen) {
        teile.push({ t: 'kreis', x: kA.x, y: -kA.y, r: fs * 0.25, fill: FARBE.blech },
            { t: 'text', x: kA.x, y: -kA.y - fs * 0.6, s: 'A', fs, anker: 'middle', farbe: FARBE.text, halo: true });
    } else {
        const links = kA.x < box.x0;
        const y = Math.min(Math.max(-kA.y - fs * 0.6, box.y0 + fs), box.y0 + box.h - fs * 1.5);
        teile.push({ t: 'text', x: links ? box.x0 + fs * 0.3 : box.x0 + box.w - fs * 0.3, y, s: links ? '← A' : 'A →', fs, anker: links ? 'start' : 'end', farbe: FARBE.text, halo: true });
    }
    teile.push({ t: 'text', x: box.x0 + box.w - fs * 0.3, y: box.y0 + box.h - fs * 0.4, s: 'vorne (du)', fs: fs * 0.8, anker: 'end', farbe: FARBE.grau, halo: true },
        { t: 'text', x: box.x0 + fs * 0.3, y: box.y0 + box.h - fs * 0.4, s: 'hinten', fs: fs * 0.8, anker: 'start', farbe: FARBE.grau, halo: true });
    return { box, teile };
}

const z2 = (v) => v.toFixed(2);
const pfad = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${z2(p.x)} ${z2(p.y)}`).join(' ');

/** Szene als SVG-Text */
export function svgAusSzene(szene, klasse = 'bf-svg', titel = '') {
    const { box, teile } = szene;
    const strich = (x) => (x.strich ? ` stroke-dasharray="${x.strich.join(' ')}"` : '');
    const inhalt = teile.map((x) => {
        if (x.t === 'linie') return `<path d="${pfad(x.pts)}" stroke="${x.farbe}" stroke-width="${x.breite}"${strich(x)} fill="none" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
        if (x.t === 'flaeche') return `<path d="${pfad(x.pts)} Z" fill="${x.fill || 'none'}"${x.rand ? ` stroke="${x.rand}" stroke-width="${x.breite || 1}"${strich(x)} vector-effect="non-scaling-stroke"` : ''}/>`;
        if (x.t === 'kreis') return `<circle cx="${z2(x.x)}" cy="${z2(x.y)}" r="${z2(x.r)}" fill="${x.fill}"${x.rand ? ` stroke="${x.rand}" stroke-width="${x.breite || 1}" vector-effect="non-scaling-stroke"` : ''}/>`;
        if (x.t === 'text') return `<text x="${z2(x.x)}" y="${z2(x.y)}" font-size="${z2(x.fs)}" text-anchor="${x.anker}" fill="${x.farbe}" font-weight="bold"${x.halo ? ` paint-order="stroke" stroke="#fff" stroke-width="${z2(x.fs * 0.22)}" stroke-linejoin="round"` : ''}>${x.s}</text>`;
        return '';
    }).join('');
    return `<svg class="${klasse}" viewBox="${z2(box.x0)} ${z2(box.y0)} ${z2(box.w)} ${z2(box.h)}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${titel}">${inhalt}</svg>`;
}

export const profilSvg = (plan, sicht, opt = {}) => svgAusSzene(szeneProfil(plan, sicht), opt.klasse || 'bf-svg', 'Profil mit Biegelinien');
export const schrittSvg = (plan, schritt, sicht, opt = {}) => svgAusSzene(szeneSchritt(plan, schritt, sicht, opt), 'bf-svg bf-schritt-svg', 'Lage in der Abkantbank');

/** Zuschnitt flach von oben: Kante A links, Biegelinien mit Nummer und Mass */
export function szeneZuschnitt(plan, W = 600) {
    const bg = plan.biegung;
    const H = 132;
    const x = (s) => 16 + (s / bg.gesamt) * (W - 32);
    const teile = [{ t: 'flaeche', pts: [{ x: 16, y: 34 }, { x: W - 16, y: 34 }, { x: W - 16, y: 84 }, { x: 16, y: 84 }], fill: '#f4f6f7', rand: FARBE.blech, breite: 2 },
        { t: 'text', x: 16, y: 26, s: 'Kante A', fs: 19, anker: 'start', farbe: FARBE.text },
        { t: 'text', x: W - 16, y: 26, s: 'Kante B', fs: 19, anker: 'end', farbe: FARBE.text }];
    bg.liste.forEach((b) => {
        const xx = x(b.abA);
        teile.push({ t: 'linie', pts: [{ x: xx, y: 34 }, { x: xx, y: 84 }], farbe: FARBE.nachher, breite: 2, strich: [6, 4] },
            { t: 'kreis', x: xx, y: 59, r: 13, fill: '#ffffff', rand: FARBE.nachher, breite: 2 },
            { t: 'text', x: xx, y: 66, s: String(b.linie), fs: 18, anker: 'middle', farbe: FARBE.nachher },
            { t: 'text', x: xx, y: 106, s: fmt(b.abA, 0), fs: 19, anker: 'middle', farbe: FARBE.text, halo: true });
    });
    teile.push({ t: 'text', x: W / 2, y: H - 4, s: `Zuschnitt ${fmt(bg.gesamt, 0)} mm · Masse ab Kante A`, fs: 15, anker: 'middle', farbe: FARBE.grau });
    return { box: { x0: 0, y0: 0, w: W, h: H }, teile };
}

export const zuschnittSvg = (plan) => svgAusSzene(szeneZuschnitt(plan), 'bf-svg bf-zuschnitt', 'Zuschnitt mit Biegelinien');

// --- PDF ------------------------------------------------------------------------

const PT = 0.3528; // 1 pt in mm
const PDF_ERSATZ = { '←': '<', '→': '>', '−': '-', '–': '-', '⇄': '<>', '↻': '', '“': '"', '„': '"', '…': '...' };
/** Text für die PDF-Standardschrift (nur Westeuropäisch) */
export const pdfText = (t) => String(t).replace(/[^\x00-\xff]/g, (c) => (c in PDF_ERSATZ ? PDF_ERSATZ[c] : '?'));
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Szene in das Rechteck (x, y, w, h) zeichnen, Seitenverhältnis bleibt, zentriert */
export function pdfSzene(doc, szene, x, y, w, h) {
    const { box, teile } = szene;
    const k = Math.min(w / box.w, h / box.h);
    const ox = x + (w - box.w * k) / 2;
    const oy = y + (h - box.h * k) / 2;
    const P = (p) => [ox + (p.x - box.x0) * k, oy + (p.y - box.y0) * k];
    const linienzug = (pts, stil, zu) => {
        const [x0, y0] = P(pts[0]);
        const d = [];
        let [px, py] = [x0, y0];
        pts.slice(1).forEach((p) => { const [qx, qy] = P(p); d.push([qx - px, qy - py]); px = qx; py = qy; });
        doc.lines(d, x0, y0, [1, 1], stil, zu);
    };
    const breite = (b) => Math.max(0.15, (b || 1) * 0.2);
    const strich = (s) => doc.setLineDashPattern(s ? s.map((v) => v * 0.3) : [], 0);
    // wie im SVG: nichts ausserhalb des Rahmens zeichnen (Blech läuft hinten aus dem Bild)
    const bx = P({ x: box.x0, y: box.y0 });
    doc.saveGraphicsState();
    doc.rect(bx[0], bx[1], box.w * k, box.h * k, null);
    doc.clip();
    doc.discardPath();
    for (const t of teile) {
        if (t.t === 'linie' && t.pts.length > 1) {
            doc.setDrawColor(...rgb(t.farbe));
            doc.setLineWidth(breite(t.breite));
            strich(t.strich);
            linienzug(t.pts, 'S', false);
            strich(null);
        } else if (t.t === 'flaeche') {
            if (t.fill) doc.setFillColor(...rgb(t.fill));
            if (t.rand) { doc.setDrawColor(...rgb(t.rand)); doc.setLineWidth(breite(t.breite)); }
            strich(t.strich);
            linienzug(t.pts, t.fill && t.rand ? 'FD' : t.fill ? 'F' : 'S', true);
            strich(null);
        } else if (t.t === 'kreis') {
            const [cx, cy] = P(t);
            doc.setFillColor(...rgb(t.fill));
            if (t.rand) { doc.setDrawColor(...rgb(t.rand)); doc.setLineWidth(breite(t.breite)); }
            doc.circle(cx, cy, t.r * k, t.rand ? 'FD' : 'F');
        } else if (t.t === 'text') {
            const [tx, ty] = P(t);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(Math.max(5, (t.fs * k) / PT));
            doc.setTextColor(...rgb(t.farbe));
            doc.text(pdfText(t.s), tx, ty, { align: t.anker === 'middle' ? 'center' : t.anker === 'end' ? 'right' : 'left' });
        }
    }
    doc.restoreGraphicsState();
}

/**
 * Seiten „Biegefolge“: Profil, Anrisstabelle, Zuschnitt, dann je Biegung eine
 * Kachel (2 Spalten). seite: { doc, margin, pageWidth, pageHeight, newPage(titel) → y }.
 */
export function pdfBiegefolge(seite, plan, sicht, opt = {}) {
    const { doc, margin, pageWidth, pageHeight } = seite;
    const max = opt.maxWinkel ?? STANDARD.maxWinkel;
    const unten = pageHeight - 14;
    const breite = pageWidth - 2 * margin;
    const DUNKEL = rgb(FARBE.blech);
    const BLAU = rgb(FARBE.nachher);
    let y = seite.newPage('Biegefolge');

    // Kopf: Profil links, Anrisstabelle rechts
    const pb = 66;
    doc.setDrawColor(227, 231, 235);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, pb, 48, 2, 2, 'S');
    pdfSzene(doc, szeneProfil(plan, sicht), margin + 1, y + 1, pb - 2, 46);
    const konisch = plan.kette.conical;
    const kopf = ['Linie', 'ab Kante A', 'ab Kante B', 'Bank', 'Innen', ...(sicht ? ['Sichtseite'] : [])];
    const zeilen = plan.biegung.liste.map((b) => [String(b.linie),
        konisch ? `${fmt(b.abA, 0)} / ${fmt(b.abAhinten, 0)}` : fmt(b.abA, 0),
        konisch ? `${fmt(b.abB, 0)} / ${fmt(b.abBhinten, 0)}` : fmt(b.abB, 0),
        `${fmt(b.bank)}°${b.umschlag ? ' U' : ''}`, `${fmt(b.innen)}°`,
        ...(sicht ? [(b.turn > 0 ? 'L' : 'R') === sicht ? 'innen' : 'aussen'] : [])]);
    let tabEnde = y + 48;
    if (typeof doc.autoTable === 'function') {
        doc.autoTable({
            startY: y, margin: { left: margin + pb + 4, right: margin }, head: [kopf], body: zeilen, theme: 'grid',
            styles: { fontSize: 9, cellPadding: 1.6, halign: 'right', textColor: [44, 62, 80] },
            headStyles: { fillColor: [241, 243, 245], textColor: [73, 80, 87], fontStyle: 'bold', halign: 'right' },
            columnStyles: { 0: { halign: 'center', fontStyle: 'bold' }, 3: { fontStyle: 'bold' } }
        });
        tabEnde = Math.max(tabEnde, doc.lastAutoTable.finalY);
    }
    y = tabEnde + 3;
    pdfSzene(doc, szeneZuschnitt(plan, 900), margin, y, breite, breite * 132 / 900);
    y += breite * 132 / 900 + 3;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(108, 117, 125);
    const hinweis = `Masse in mm, Schenkel wie in der Abwicklung, Biegelinien anreissen und an die Vorderkante der Oberwange legen. Bank = Biegewinkel an der Abkantbank (180° - Innenwinkel), ohne Rückfederung. Grösster Biegewinkel ${fmt(max)}°, darüber vorbiegen und zudrücken. U = Umschlag.${sicht ? ' Sichtseite orange.' : ''}`;
    const hz = doc.splitTextToSize(pdfText(hinweis), breite);
    doc.text(hz, margin, y + 3);
    y += hz.length * 3.4 + 4;

    // Kacheln
    const sp = 6;
    const kw = (breite - sp) / 2;
    const skizzeH = 36;
    const textW = kw - 6;
    const inhalt = (st) => {
        doc.setFontSize(9);
        const anw = anweisungen(st, sicht, { maxWinkel: max }).map((t, i) => doc.splitTextToSize(pdfText(`${i + 1}. ${t}`), textW));
        doc.setFontSize(8);
        const warn = st.warnungen.map((w) => doc.splitTextToSize(pdfText(`${w.stufe === 'kollision' ? 'KOLLISION: ' : 'Prüfen: '}${w.text}`), textW));
        const marken = [st.wenden ? 'Blech wenden' : '', st.drehen ? 'Enden tauschen' : '', st.lageVonHand ? 'Lage von Hand' : ''].filter(Boolean);
        const h = 13 + skizzeH + 4 + (marken.length ? 5 : 0) + anw.flat().length * 3.75 + (warn.length ? 1.5 + warn.flat().length * 3.3 : 0) + 1;
        return { anw, warn, marken, h };
    };
    const kachel = (st, x, y0, h, inh) => {
        const b = st.biegung;
        const kol = st.warnungen.some((w) => w.stufe === 'kollision');
        doc.setDrawColor(...(kol ? rgb(FARBE.rot) : [206, 212, 218]));
        doc.setLineWidth(kol ? 0.6 : 0.3);
        doc.roundedRect(x, y0, kw, h, 2, 2, 'S');
        // Kopf: Kästchen zum Abhaken, Nummer, Linie
        doc.setDrawColor(...DUNKEL);
        doc.setLineWidth(0.35);
        doc.rect(x + 3, y0 + 4, 5, 5, 'S');
        doc.setFillColor(...DUNKEL);
        doc.roundedRect(x + 10, y0 + 3, 9, 7, 1.2, 1.2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(255, 255, 255);
        doc.text(String(st.nr), x + 14.5, y0 + 8.3, { align: 'center' });
        doc.setTextColor(...DUNKEL);
        doc.setFontSize(11);
        doc.text(pdfText(`Linie ${b.linie}${b.umschlag ? ' · Umschlag' : ''}`), x + 22, y0 + 8.3);
        doc.setTextColor(...BLAU);
        doc.setFontSize(18);
        const grad = b.umschlag ? max : b.ziel;
        doc.text(`${fmt(grad)}°`, x + kw - 3, y0 + 9, { align: 'right' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(108, 117, 125);
        doc.text(b.umschlag ? 'Bank, dann zudrücken' : 'Bank', x + kw - 3, y0 + 12, { align: 'right' });
        // Skizze
        let yy = y0 + 13;
        doc.setDrawColor(238, 240, 242);
        doc.setLineWidth(0.2);
        doc.rect(x + 3, yy, kw - 6, skizzeH, 'S');
        pdfSzene(doc, szeneSchritt(plan, st, sicht, { maxWinkel: max }), x + 3.5, yy + 0.5, kw - 7, skizzeH - 1);
        yy += skizzeH + 4;
        if (inh.marken.length) {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9);
            doc.setTextColor(147, 81, 22);
            doc.text(pdfText(inh.marken.join('  ·  ')), x + 3, yy);
            yy += 5;
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(...DUNKEL);
        inh.anw.forEach((zz) => { doc.text(zz, x + 3, yy); yy += zz.length * 3.75; });
        if (inh.warn.length) {
            yy += 1.5;
            doc.setFontSize(8);
            st.warnungen.forEach((w, i) => {
                doc.setTextColor(...(w.stufe === 'kollision' ? rgb(FARBE.rot) : [147, 81, 22]));
                doc.text(inh.warn[i], x + 3, yy);
                yy += inh.warn[i].length * 3.3;
            });
        }
    };
    for (let i = 0; i < plan.schritte.length; i += 2) {
        const paar = plan.schritte.slice(i, i + 2);
        const inh = paar.map(inhalt);
        const h = Math.max(...inh.map((x) => x.h));
        if (y + h > unten) y = seite.newPage('Biegefolge (Fortsetzung)');
        paar.forEach((st, j) => kachel(st, margin + j * (kw + sp), y, h, inh[j]));
        y += h + sp;
    }
    return doc;
}

/** Eigenes PDF nur mit der Biegefolge (Knopf im Tab) */
export function pdfNurBiegefolge(JsPDF, plan, sicht, kopf = {}, opt = {}) {
    const doc = new JsPDF('p', 'mm', 'a4');
    const margin = 15;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    let erste = true;
    const newPage = (titel) => {
        if (!erste) doc.addPage();
        erste = false;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(16);
        doc.setTextColor(44, 62, 80);
        doc.text(pdfText(titel), margin, 18);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(100, 100, 100);
        const zeile = [kopf.projectNumber, kopf.projectName, kopf.profileName,
            [kopf.materialType, kopf.materialThickness ? `${kopf.materialThickness} mm` : ''].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
        if (zeile) doc.text(pdfText(zeile), pageWidth - margin, 18, { align: 'right' });
        return 26;
    };
    pdfBiegefolge({ doc, margin, pageWidth, pageHeight, newPage }, plan, sicht, opt);
    const n = doc.internal.getNumberOfPages();
    const datum = (opt.datum || new Date()).toLocaleDateString('de-CH');
    for (let i = 1; i <= n; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text(`Seite ${i} von ${n}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
        doc.text(`Erstellt mit openBender · ${datum}`, margin, pageHeight - 8);
    }
    return doc;
}

/** Dateiname wie die übrigen PDFs: Projekt_Profil_Biegefolge_Datum_Zeit.pdf */
export function pdfDateiname(kopf = {}, jetzt = new Date()) {
    const teil = (t) => String(t || '').trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-');
    const zwei = (z) => String(z).padStart(2, '0');
    const stempel = `${jetzt.getFullYear()}-${zwei(jetzt.getMonth() + 1)}-${zwei(jetzt.getDate())}_${zwei(jetzt.getHours())}${zwei(jetzt.getMinutes())}`;
    return [teil(kopf.projectNumber), teil(kopf.profileName), 'Biegefolge', stempel].filter(Boolean).join('_') + '.pdf';
}

/** Text-Anweisungen eines Schritts */
export function anweisungen(schritt, sicht, opt = {}) {
    const max = opt.maxWinkel ?? STANDARD.maxWinkel;
    const b = schritt.biegung;
    const z = [];
    z.push(`Linie ${b.linie} an die Biegekante (Vorderkante Oberwange).`);
    z.push(schritt.vorne === 'A' ? 'Kante A nach vorne zu dir.' : 'Kante A nach hinten, Kante B nach vorne zu dir.');
    if (sicht === 'L' || sicht === 'R') z.push(schritt.oben === sicht ? 'Sichtseite oben.' : 'Sichtseite unten.');
    if (b.umschlag) z.push(`Auf ${fmt(max)}° vorbiegen, dann zudrücken.`);
    else if (b.ueberMax) z.push(`Auf ${fmt(max)}° biegen, dann auf ${fmt(b.bank)}° nachdrücken.`);
    else z.push(`Auf ${fmt(b.bank)}° biegen.`);
    return z;
}

// --- Stil ---------------------------------------------------------------------

const STIL = `
.bf { display: grid; grid-template-columns: minmax(300px, 430px) minmax(0, 1fr); gap: 20px; align-items: start; color: var(--tinte); }
.bf * { box-sizing: border-box; }
.bf-karte { background: #fff; border: 1px solid var(--linie-2); border-radius: 10px; padding: 14px 16px; margin-bottom: 14px; }
.bf-karte h3 { margin: 0 0 10px; font-size: 1rem; text-transform: uppercase; letter-spacing: .03em; color: var(--tinte); }
.bf-segment { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
.bf-segment button { flex: 1 1 0; min-height: 48px; min-width: 80px; padding: 8px 10px; font-size: 1rem; font-weight: bold; border: 2px solid var(--linie); background: var(--flaeche-2); color: var(--text-2); border-radius: 8px; cursor: pointer; }
.bf-segment button.aktiv { border-color: #e67e22; background: #fdebd0; color: #935116; }
.bf-svg { width: 100%; height: auto; display: block; background: #fff; font-family: inherit; }
.bf-profil { max-height: 260px; }
.bf-hinweis { color: var(--matt); font-size: .88rem; margin: 8px 0 0; }
.bf-meldung { border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; font-size: 1rem; }
.bf-meldung.leer { background: var(--haupt-hell); color: var(--haupt-tief); border: 1px solid var(--linie); }
.bf-meldung.warnung { background: #fef5e7; color: #935116; border: 1px solid #f8c471; }
.bf-tabelle-rahmen { overflow-x: auto; margin-top: 10px; }
.bf-tabelle { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.bf-tabelle th, .bf-tabelle td { padding: 10px 6px; text-align: right; border-bottom: 1px solid var(--linie-3); white-space: nowrap; }
.bf-tabelle th { background: var(--flaeche-2); font-size: .8rem; color: var(--text-2); }
.bf-tabelle td:first-child, .bf-tabelle th:first-child { text-align: center; font-weight: bold; }
.bf-tabelle td.bf-links, .bf-tabelle th.bf-links { text-align: left; }
.bf-kopf { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.bf-kopf .bf-status { flex: 1 1 200px; color: var(--text-2); }
.bf-knopf { min-height: 48px; padding: 8px 16px; font-size: 1rem; font-weight: bold; border: 2px solid var(--linie); background: var(--flaeche-2); color: var(--tinte); border-radius: 8px; cursor: pointer; }
.bf-knopf:disabled { opacity: .35; cursor: default; }
.bf-knopf.bf-druck { border-color: var(--haupt); background: var(--haupt-hell); color: var(--haupt-tief); }
.bf-schritte { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 14px; }
.bf-schritt { background: #fff; border: 1px solid var(--linie-2); border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
.bf-schritt.kollision { border-color: #c0392b; box-shadow: 0 0 0 1px #c0392b inset; }
.bf-schritt-kopf { display: flex; align-items: baseline; gap: 10px; }
.bf-nr { background: var(--kopf); color: #fff; border-radius: 8px; padding: 4px 10px; font-weight: bold; font-size: 1.1rem; }
.bf-linie { font-weight: bold; font-size: 1.05rem; flex: 1; }
.bf-grad { font-size: 1.9rem; font-weight: bold; color: var(--haupt); line-height: 1; }
.bf-grad small { display: block; font-size: .72rem; color: var(--matt); font-weight: normal; text-align: right; }
.bf-schritt-svg { border: 1px solid var(--linie-3); border-radius: 8px; max-height: 260px; }
.bf-anw { margin: 0; padding-left: 20px; font-size: 1.02rem; }
.bf-anw li { margin: 3px 0; }
.bf-marken { display: flex; gap: 6px; flex-wrap: wrap; }
.bf-marke { border-radius: 999px; padding: 5px 12px; font-weight: bold; font-size: .95rem; background: var(--haupt-hell); color: var(--haupt-tief); }
.bf-marke.wenden { background: #fdebd0; color: #935116; }
.bf-marke.hand { background: #f2f3f4; color: #616a6b; }
.bf-warn { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; }
.bf-warn li { border-radius: 8px; padding: 8px 10px; font-size: .93rem; }
.bf-warn li.pruefen { background: #fef5e7; color: #935116; }
.bf-warn li.kollision { background: #fdedec; color: #922b21; font-weight: bold; }
.bf-tasten { display: flex; gap: 8px; }
.bf-tasten button { min-height: 48px; min-width: 56px; font-size: 1.2rem; border: 2px solid var(--linie); background: var(--flaeche-2); border-radius: 8px; cursor: pointer; color: var(--tinte); }
.bf-tasten button.bf-lage { flex: 1; font-size: 1rem; font-weight: bold; }
.bf-tasten button:disabled { opacity: .35; cursor: default; }
@media (max-width: 1150px) { .bf { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 520px) {
  .bf-schritte { grid-template-columns: minmax(0, 1fr); }
  .bf-tabelle th, .bf-tabelle td { padding: 8px 5px; font-size: .9rem; }
}
`;

// --- Modul --------------------------------------------------------------------

const WINKEL_SCHLUESSEL = 'openbender.winkel';
const WINKEL_EVENT = 'openbender:winkelanzeige';

function leseWinkelEinstellung() {
    try { return JSON.parse(localStorage.getItem(WINKEL_SCHLUESSEL) || '{}') || {}; } catch (e) { return {}; }
}

/** maxBend der Winkelanzeige; 0 (= kein Hinweis) oder ungültig: Standard 136° */
export function maxAusEinstellung(e) {
    const m = Number(e && e.maxBend);
    return Number.isFinite(m) && m >= 90 && m < 180 ? m : STANDARD.maxWinkel;
}

let abmelden = null;

const leereDaten = () => ({ v: 1, sicht: null, reihenfolge: null, lage: {} });

function vervollstaendige(d) {
    const x = d && typeof d === 'object' ? d : {};
    return {
        v: 1,
        sicht: x.sicht === 'L' || x.sicht === 'R' ? x.sicht : null,
        reihenfolge: Array.isArray(x.reihenfolge) ? x.reihenfolge.filter(Number.isInteger) : null,
        lage: x.lage && typeof x.lage === 'object' ? { ...x.lage } : {}
    };
}

export default {
    id: 'biegefolge',
    name: 'Biegefolge',
    version: '0.2.0',
    apiVersion: 1,
    author: 'Bastian',
    description: 'Biegereihenfolge für die Handabkantbank: Anrissmasse, Winkel an der Bank, Lage des Blechs je Biegung und Sichtseite.',

    dispose() {
        if (abmelden) abmelden();
        abmelden = null;
    },

    register(api) {
        const esc = api.ui.esc;
        let daten = leereDaten();
        let plan = null;

        // Grösster Biegewinkel: dieselbe Einstellung wie die Winkelanzeige von
        // OpenBender (⚙️ Einstellungen → Allgemein → Winkel, js/utils/AngleMode.js).
        // Die Modul-Schnittstelle kennt sie noch nicht, darum direkt gelesen.
        const maxWinkel = () => maxAusEinstellung(leseWinkelEinstellung());
        const neuZeichnen = () => { if (sichtbar()) zeigen(); };
        document.addEventListener(WINKEL_EVENT, neuZeichnen);
        abmelden = () => document.removeEventListener(WINKEL_EVENT, neuZeichnen);

        const tab = api.ui.addTab({
            id: 'folge',
            label: 'Biegefolge',
            shortLabel: 'Biegen',
            title: 'Biegereihenfolge für die Abkantbank',
            docType: 'profile',
            onShow: () => zeigen()
        });
        const el = tab.container;

        const sichtbar = () => api.ui.currentTab() === tab.key && api.documents.current() === 'profile';
        api.on('profile:updated', () => { if (sichtbar()) zeigen(); });
        api.on('document:loaded', () => { if (sichtbar()) zeigen(); });

        // Sichtseite im Profil-Editor zeigen
        api.canvas.onDraw((ctx, info) => {
            if (api.documents.current() !== 'profile') return;
            const d = vervollstaendige(api.data.get());
            if (!d.sicht) return;
            const k = kette({ points: info.points, segments: info.segments });
            if (k.fehler) return;
            const seite = d.sicht === 'L' ? 1 : -1;
            ctx.strokeStyle = 'rgba(230, 126, 34, 0.85)';
            ctx.lineWidth = 4 / info.scale;
            ctx.lineCap = 'round';
            versatz(k.punkte, 5 / info.scale, seite).forEach(([a, c]) => {
                ctx.beginPath();
                ctx.moveTo(a.x, -a.y);
                ctx.lineTo(c.x, -c.y);
                ctx.stroke();
            });
        });

        const speichern = () => {
            api.data.set(daten);
            api.canvas.redraw();
        };

        // Plan eines Profils (für Tab und PDF): gespeicherte Reihenfolge, sonst Vorschlag
        const planFuer = (profil, d) => {
            const p = planen(profil, { maxWinkel: maxWinkel(), reihenfolge: d.reihenfolge, lage: d.lage });
            // gespeicherte Reihenfolge passt nicht mehr zum Profil: auch die Lagen verwerfen
            return !p.fehler && d.reihenfolge && !p.vonHand ? planen(profil, { maxWinkel: maxWinkel() }) : p;
        };

        // Zusatzseiten im PDF-Rüstauftrag (Auswahl im PDF-Dialog, zuerst aus)
        api.pdf.addPages((pdf) => {
            const d = vervollstaendige(api.data.get());
            const p = planFuer(pdf.profile, d);
            if (p.fehler || !p.schritte.length) return;
            pdfBiegefolge(pdf, p, d.sicht, { maxWinkel: maxWinkel() });
        }, { id: 'folge', label: 'Biegefolge (Lage in der Abkantbank je Biegung)', standard: false });

        async function pdfDrucken() {
            const JsPDF = api.libs.jsPDF;
            if (!JsPDF) {
                api.ui.toast('Die PDF-Bibliothek ist nicht geladen. Ohne Internet geht das PDF noch nicht.', 'warning', 6000);
                return;
            }
            const kopf = api.project.get() || {};
            const jetzt = new Date();
            const doc = pdfNurBiegefolge(JsPDF, plan, daten.sicht, kopf, { maxWinkel: maxWinkel(), datum: jetzt });
            await api.ui.saveFile(pdfDateiname(kopf, jetzt), doc.output('blob'), 'application/pdf');
        }

        function zeigen() {
            daten = vervollstaendige(api.data.get());
            const max = maxWinkel();
            plan = planen(api.profile.get(), { maxWinkel: max, reihenfolge: daten.reihenfolge, lage: daten.lage });
            // ungültige gespeicherte Reihenfolge (Profil geändert) verwerfen
            if (!plan.fehler && daten.reihenfolge && !plan.vonHand) {
                daten.reihenfolge = null;
                daten.lage = {};
                api.data.set(daten);
                api.ui.toast('Das Profil hat sich geändert. Die Biegefolge ist neu vorgeschlagen.', 'info', 4000);
                plan = planen(api.profile.get(), { maxWinkel: max });
            }
            el.innerHTML = `<style>${STIL}</style><div class="bf">${plan.fehler ? fehlerHtml() : `<div class="bf-links">${linksHtml(max)}</div><div class="bf-rechts">${rechtsHtml(max)}</div>`}</div>`;
        }

        function fehlerHtml() {
            return `<div class="bf-meldung leer" style="grid-column: 1 / -1">${esc(plan.text)}</div>`;
        }

        function linksHtml(max) {
            const bg = plan.biegung;
            const s = daten.sicht;
            const knopf = (wert, text) => `<button type="button" data-act="sicht" data-wert="${wert}" class="${(s || '') === wert ? 'aktiv' : ''}">${text}</button>`;
            const konisch = plan.kette.conical;
            const zeilen = bg.liste.map((b) => `<tr>
                <td>${b.linie}</td>
                <td>${konisch ? `${fmt(b.abA, 0)} / ${fmt(b.abAhinten, 0)}` : fmt(b.abA, 0)}</td>
                <td>${konisch ? `${fmt(b.abB, 0)} / ${fmt(b.abBhinten, 0)}` : fmt(b.abB, 0)}</td>
                <td><b>${fmt(b.bank)}°</b>${b.umschlag ? ' U' : ''}</td>
                <td>${fmt(b.innen)}°</td>
                ${s ? `<td class="bf-links">${(b.turn > 0 ? 'L' : 'R') === s ? 'innen' : 'aussen'}</td>` : ''}
            </tr>`).join('');
            return `
            <div class="bf-karte">
                <h3>Profil und Sichtseite</h3>
                ${profilSvg(plan, s, { klasse: 'bf-svg bf-profil' })}
                <div class="bf-segment">${knopf('', 'Keine')}${knopf('L', 'Seite I')}${knopf('R', 'Seite II')}</div>
                <p class="bf-hinweis">Die Sichtseite wird orange gezeigt, auch im Profil-Editor und in jeder Skizze.</p>
            </div>
            <div class="bf-karte">
                <h3>Anreissen</h3>
                ${bg.liste.length ? zuschnittSvg(plan) : ''}
                <div class="bf-tabelle-rahmen"><table class="bf-tabelle">
                    <thead><tr><th>Linie</th><th>ab Kante A${konisch ? '<br>vorne / hinten' : ''}</th><th>ab Kante B${konisch ? '<br>vorne / hinten' : ''}</th><th>Bank</th><th>Innen</th>${s ? '<th class="bf-links">Sicht&shy;seite</th>' : ''}</tr></thead>
                    <tbody>${zeilen}</tbody>
                </table></div>
                <p class="bf-hinweis">Masse in mm, Schenkel wie in der Abwicklung. Bank = Winkel an der Abkantbank (180° − Innenwinkel), ohne Rückfederung. U = Umschlag.</p>
            </div>
            <div class="bf-karte">
                <h3>Abkantbank</h3>
                <p>Grösster Biegewinkel: <b>${esc(fmt(max))}°</b>. Darüber: auf ${esc(fmt(max))}° biegen, dann zudrücken oder nachdrücken.</p>
                <p class="bf-hinweis">Einstellen unter Einstellungen → Allgemein → Winkel. Die Masse der Oberwange fehlen noch. Bis dahin prüft die App nur grob und zeigt Hinweise zum Kontrollieren.</p>
            </div>`;
        }

        function rechtsHtml(max) {
            if (!plan.schritte.length) return '<div class="bf-meldung leer">Das Profil hat keine Biegung.</div>';
            const n = plan.schritte.length;
            const kollisionen = plan.schritte.filter((x) => x.warnungen.some((w) => w.stufe === 'kollision')).length;
            const karten = plan.schritte.map((st, i) => {
                const b = st.biegung;
                const marken = [];
                if (st.wenden) marken.push('<span class="bf-marke wenden">↻ Blech wenden</span>');
                if (st.drehen) marken.push('<span class="bf-marke">⇄ Enden tauschen</span>');
                if (st.lageVonHand) marken.push('<span class="bf-marke hand">Lage von Hand</span>');
                const kol = st.warnungen.some((w) => w.stufe === 'kollision');
                return `<div class="bf-schritt${kol ? ' kollision' : ''}">
                    <div class="bf-schritt-kopf">
                        <span class="bf-nr">${st.nr}</span>
                        <span class="bf-linie">Linie ${b.linie}${b.umschlag ? ' · Umschlag' : ''}</span>
                        <span class="bf-grad">${fmt(Math.min(b.ziel, b.umschlag ? max : b.ziel))}°<small>Bank${b.umschlag ? ', dann zu' : ''}</small></span>
                    </div>
                    ${schrittSvg(plan, st, daten.sicht, { maxWinkel: max })}
                    ${marken.length ? `<div class="bf-marken">${marken.join('')}</div>` : ''}
                    <ol class="bf-anw">${anweisungen(st, daten.sicht, { maxWinkel: max }).map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
                    ${st.warnungen.length ? `<ul class="bf-warn">${st.warnungen.map((w) => `<li class="${w.stufe}">${esc(w.text)}</li>`).join('')}</ul>` : ''}
                    <div class="bf-tasten">
                        <button type="button" data-act="hoch" data-i="${i}" title="Früher biegen" aria-label="Früher biegen"${i === 0 ? ' disabled' : ''}>▲</button>
                        <button type="button" data-act="runter" data-i="${i}" title="Später biegen" aria-label="Später biegen"${i === n - 1 ? ' disabled' : ''}>▼</button>
                        <button type="button" class="bf-lage" data-act="lage" data-i="${i}">⇄ Lage tauschen</button>
                    </div>
                </div>`;
            }).join('');
            const status = plan.vonHand || Object.keys(daten.lage).length ? 'Reihenfolge von Hand angepasst.' : 'Vorschlag der App: Umschläge zuerst, dann von aussen nach innen.';
            return `
            <div class="bf-kopf">
                <span class="bf-status">${esc(status)}</span>
                <button type="button" class="bf-knopf" data-act="vorschlag"${plan.vonHand || Object.keys(daten.lage).length ? '' : ' disabled'}>Vorschlag wiederherstellen</button>
                <button type="button" class="bf-knopf bf-druck" data-act="pdf">Biegefolge als PDF</button>
            </div>
            ${kollisionen ? `<div class="bf-meldung warnung">${kollisionen === 1 ? 'Ein Schritt stösst' : `${kollisionen} Schritte stossen`} an die Oberwange. Reihenfolge oder Lage ändern.</div>` : ''}
            <div class="bf-schritte">${karten}</div>`;
        }

        el.addEventListener('click', (e) => {
            const t = e.target.closest('[data-act]');
            if (!t || !plan || plan.fehler) return;
            const act = t.dataset.act;
            if (act === 'pdf') {
                pdfDrucken().catch((err) => api.ui.toast(`PDF nicht möglich: ${err.message}`, 'warning', 6000));
                return;
            }
            const folge = plan.schritte.map((s) => s.biegung.linie);
            const i = Number(t.dataset.i);
            if (act === 'sicht') {
                daten.sicht = t.dataset.wert || null;
            } else if (act === 'hoch' && i > 0) {
                [folge[i - 1], folge[i]] = [folge[i], folge[i - 1]];
                daten.reihenfolge = folge;
            } else if (act === 'runter' && i < folge.length - 1) {
                [folge[i + 1], folge[i]] = [folge[i], folge[i + 1]];
                daten.reihenfolge = folge;
            } else if (act === 'lage') {
                const st = plan.schritte[i];
                daten.lage = { ...daten.lage, [st.biegung.linie]: st.vorne === 'A' ? 'B' : 'A' };
                daten.reihenfolge = folge;
            } else if (act === 'vorschlag') {
                daten.reihenfolge = null;
                daten.lage = {};
            } else return;
            speichern();
            zeigen();
        });

    }
};
