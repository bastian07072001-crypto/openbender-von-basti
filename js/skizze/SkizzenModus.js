/**
 * Skizzen-Modus (Taste ✏️ Skizze im Zeichnen-Tab).
 *
 * Das Profil wird mit dem Apple Pencil (oder Maus, ohne Stift auch mit dem
 * Finger) grob aufs Raster gezeichnet, gerne krumm und in mehreren Zügen:
 * ein neuer Strich, der am Ende (oder Anfang) des bisherigen beginnt, wird
 * angehängt. Die Tinte reagiert auf den Stiftdruck und wird geglättet.
 * Nach jedem Strich zeigt die App das erkannte Profil (SkizzenErkennung)
 * über der Skizze. „Übernehmen“ macht daraus das Profil im Editor; alle
 * Längen sind dann offen und werden mit den Schreibzonen (MassZonen)
 * eingetragen.
 *
 * Mit dem Stift zeichnen, mit dem Finger wie gewohnt verschieben und
 * zoomen. Solange noch kein Stift benutzt wurde (Handy, iPad ohne Pencil),
 * zeichnet auch ein einzelner Finger; zwei Finger verschieben/zoomen.
 *
 * Die Skizze liegt in Profil-mm (folgt also Verschieben und Zoomen) und
 * wird nicht gespeichert. Erkannt wird in Bildschirm-Pixeln (Profil-mm ×
 * Massstab), damit die Toleranzen zur Hand passen und nicht zum Zoom.
 */
import { skizzeErkennen, strichAnhaengen, schrittePunkte } from './SkizzenErkennung.js';
import { globalEventBus } from '../utils/EventBus.js';

const ANSCHLUSS_PX = 34;     // so nah am Ende angesetzt, gilt ein Strich als Fortsetzung

export class SkizzenModus {
    /**
     * opts: { view, canvas, container, button, darf () → bool (Profil-Tab, nicht gesperrt),
     *         sperrHinweis (), uebernehmen ({ steps, start, direction }) (Profil setzen, Längen in mm) }
     */
    constructor({ view, canvas, container, button, darf, sperrHinweis = () => {}, uebernehmen }) {
        this.view = view;
        this.canvas = canvas;
        this.container = container;
        this.button = button;
        this.darf = darf;
        this.sperrHinweis = sperrHinweis;
        this.uebernehmenCb = uebernehmen;

        this.aktiv = false;
        this.stiftGesehen = false;
        this.striche = [];        // abgeschlossene Striche: [{ punkte: [{x,y,p}] }] in Profil-mm
        this.kette = [];          // verbundener Linienzug (Profil-mm) aus den Strichen
        this.ergebnis = null;     // Erkennung der Kette (Profil-mm)
        this.zug = null;          // laufender Strich { id, punkte, glatt }

        this.bauen();
        if (this.button) this.button.addEventListener('click', (e) => {
            e.preventDefault();
            this.umschalten();
        });
        globalEventBus.on('view:changed', () => this.zeichnen());
        globalEventBus.on('sperre:changed', (g) => { if (g) this.beenden(); });
        globalEventBus.on('tab:changed', () => this.beenden());
        window.addEventListener('resize', () => this.groesse());
    }

    // --- Oberfläche ---------------------------------------------------------

    bauen() {
        const tinte = document.createElement('canvas');
        tinte.className = 'skizze-tinte hidden';
        tinte.setAttribute('aria-hidden', 'true');
        this.container.appendChild(tinte);
        this.tinte = tinte;

        const leiste = document.createElement('div');
        leiste.className = 'skizze-leiste hidden';
        leiste.innerHTML = `
            <span class="sk-text">Profil mit dem Stift aufs Raster zeichnen, gerne grob.</span>
            <span class="sk-tasten">
                <button type="button" class="sk-nochmal" disabled>Nochmal</button>
                <button type="button" class="sk-ok" disabled>Übernehmen</button>
                <button type="button" class="sk-zu" aria-label="Skizze beenden">✕</button>
            </span>`;
        this.container.appendChild(leiste);
        this.leiste = leiste;
        this.text = leiste.querySelector('.sk-text');
        this.btnOk = leiste.querySelector('.sk-ok');
        this.btnNochmal = leiste.querySelector('.sk-nochmal');
        this.btnOk.addEventListener('click', () => this.uebernehmen());
        this.btnNochmal.addEventListener('click', () => this.leeren());
        leiste.querySelector('.sk-zu').addEventListener('click', () => this.beenden());
        ['pointerdown', 'mousedown', 'touchstart'].forEach(t => leiste.addEventListener(t, (e) => e.stopPropagation(), { passive: true }));

        // Eingaben auf der Zeichenfläche abfangen, bevor der EventHandler
        // (Linie, Auswahl) sie bekommt: Lauscher in der Capture-Phase am Container
        const c = this.container;
        c.addEventListener('pointerdown', (e) => this.runter(e), true);
        c.addEventListener('pointermove', (e) => this.bewegen(e), true);
        c.addEventListener('pointerup', (e) => this.hoch(e), true);
        c.addEventListener('pointercancel', (e) => this.abbruch(e), true);
        ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(t => c.addEventListener(t, (e) => this.touchFiltern(e), { capture: true, passive: false }));
        ['mousedown', 'mousemove', 'mouseup', 'click', 'dblclick'].forEach(t => c.addEventListener(t, (e) => {
            if (this.aktiv && e.target === this.canvas && (t !== 'mousedown' || e.button === 0)) e.stopPropagation();
        }, true));
    }

    umschalten() {
        if (this.aktiv) this.beenden();
        else this.starten();
    }

    starten() {
        if (!this.darf()) {
            this.sperrHinweis();
            return;
        }
        this.aktiv = true;
        document.body.classList.add('skizze-aktiv');
        if (this.button) {
            this.button.classList.add('active');
            this.button.setAttribute('aria-pressed', 'true');
        }
        this.tinte.classList.remove('hidden');
        this.leiste.classList.remove('hidden');
        this.leeren();
        this.groesse();
    }

    beenden() {
        if (!this.aktiv) return;
        this.aktiv = false;
        this.zug = null;
        document.body.classList.remove('skizze-aktiv');
        if (this.button) {
            this.button.classList.remove('active');
            this.button.setAttribute('aria-pressed', 'false');
        }
        this.tinte.classList.add('hidden');
        this.leiste.classList.add('hidden');
        this.striche = [];
        this.kette = [];
        this.ergebnis = null;
    }

    leeren() {
        this.striche = [];
        this.kette = [];
        this.ergebnis = null;
        this.zug = null;
        this.melden();
        this.zeichnen();
    }

    melden(fehler) {
        const e = this.ergebnis;
        if (fehler) this.text.textContent = fehler;
        else if (!e) this.text.textContent = 'Profil mit dem Stift aufs Raster zeichnen, gerne grob. Weiterzeichnen am Ende hängt an.';
        else {
            const n = e.steps.length;
            const u = e.umschlaege.length;
            this.text.textContent = `Erkannt: ${n} Schenkel${u ? `, ${u} Umschlag` : ''}. Passt es? Sonst weiterzeichnen oder Nochmal.`;
        }
        this.btnOk.disabled = !e;
        this.btnNochmal.disabled = !this.striche.length;
    }

    groesse() {
        if (!this.aktiv) return;
        const dpr = window.devicePixelRatio || 1;
        const w = this.container.clientWidth, h = this.container.clientHeight;
        if (this.tinte.width !== Math.round(w * dpr) || this.tinte.height !== Math.round(h * dpr)) {
            this.tinte.width = Math.round(w * dpr);
            this.tinte.height = Math.round(h * dpr);
            this.tinte.style.width = `${w}px`;
            this.tinte.style.height = `${h}px`;
        }
        this.zeichnen();
    }

    // --- Eingabe ------------------------------------------------------------

    lokal(e) {
        const r = this.canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    zeichnetMit(e) {
        if (e.pointerType === 'pen') return true;
        if (e.pointerType === 'mouse') return e.button === 0;
        // Finger: nur solange noch kein Stift benutzt wurde, und nur einer
        return !this.stiftGesehen && e.isPrimary;
    }

    runter(e) {
        if (!this.aktiv || e.target !== this.canvas) return;
        if (e.pointerType === 'pen') this.stiftGesehen = true;
        if (this.zug && e.pointerType === 'touch' && this.zug.typ === 'touch') {
            // zweiter Finger: Zeichnen abbrechen, Verschieben/Zoomen übernimmt
            this.zug = null;
            this.zeichnen();
            return;
        }
        if (!this.zeichnetMit(e)) return;
        e.preventDefault();
        e.stopPropagation();
        try { this.container.setPointerCapture(e.pointerId); } catch (err) { /* egal */ }
        const p = this.lokal(e);
        const welt = this.view.screenToWorld(p.x, p.y);
        const druck = this.druck(e);
        this.zug = { id: e.pointerId, typ: e.pointerType, punkte: [{ ...welt, p: druck }], glatt: { ...p }, letzteBreite: null };
        this.zeichnen();
    }

    druck(e) {
        // Maus und Finger melden keinen echten Druck
        if (e.pointerType !== 'pen' || !(e.pressure > 0)) return 0.5;
        return e.pressure;
    }

    bewegen(e) {
        if (!this.zug || e.pointerId !== this.zug.id) return;
        e.preventDefault();
        e.stopPropagation();
        const liste = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
        (liste.length ? liste : [e]).forEach(ev => this.punkt(ev));
    }

    punkt(ev) {
        const z = this.zug;
        const roh = this.lokal(ev);
        // leichte Glättung beim Mitlaufen (wie ein Füller, der nachzieht)
        z.glatt.x += (roh.x - z.glatt.x) * 0.55;
        z.glatt.y += (roh.y - z.glatt.y) * 0.55;
        const welt = this.view.screenToWorld(z.glatt.x, z.glatt.y);
        const letzter = z.punkte[z.punkte.length - 1];
        if (Math.hypot(welt.x - letzter.x, welt.y - letzter.y) * this.view.scale < 1) return;
        z.punkte.push({ ...welt, p: this.druck(ev) });
        this.stueckZeichnen(z);
    }

    hoch(e) {
        if (!this.zug || e.pointerId !== this.zug.id) return;
        e.preventDefault();
        e.stopPropagation();
        const z = this.zug;
        this.zug = null;
        const roh = this.lokal(e);
        const ende = this.view.screenToWorld(roh.x, roh.y);
        z.punkte.push({ ...ende, p: z.punkte[z.punkte.length - 1].p });
        if (z.punkte.length < 3) {      // nur angetippt
            this.zeichnen();
            return;
        }
        this.strichFertig(z.punkte);
    }

    abbruch(e) {
        if (!this.zug || e.pointerId !== this.zug.id) return;
        this.zug = null;
        this.zeichnen();
    }

    // Touch-Ereignisse (EventHandler arbeitet mit touchstart/-move/-end) nicht
    // durchlassen, wenn sie zum Zeichnen gehören
    touchFiltern(e) {
        if (!this.aktiv || e.target !== this.canvas) return;
        const t = e.changedTouches && e.changedTouches[0];
        const stift = t && t.touchType === 'stylus';
        if (stift) this.stiftGesehen = true;
        const fingerZeichnet = !this.stiftGesehen && e.touches.length <= 1 && (this.zug || e.type === 'touchstart' || e.type === 'touchend');
        if (stift || fingerZeichnet) {
            e.stopPropagation();
            if (e.cancelable) e.preventDefault();
        }
    }

    strichFertig(punkte) {
        const fang = ANSCHLUSS_PX / this.view.scale;
        const plain = punkte.map(q => ({ x: q.x, y: q.y }));
        const { punkte: kette, neu } = strichAnhaengen(this.kette, plain, fang);
        if (neu) this.striche = [];
        this.striche.push({ punkte });
        this.kette = kette;
        this.erkennen();
    }

    erkennen() {
        const s = this.view.scale;
        const px = this.kette.map(q => ({ x: q.x * s, y: q.y * s }));
        const r = skizzeErkennen(px);
        if (r.error) {
            this.ergebnis = null;
            this.melden(`${r.error} Bitte grösser zeichnen.`);
        } else {
            this.ergebnis = {
                start: { x: r.start.x / s, y: r.start.y / s },
                direction: r.direction,
                umschlaege: r.umschlaege,
                steps: r.steps.map(st => ({ length: st.length / s, turn: st.turn }))
            };
            this.melden();
        }
        this.zeichnen();
    }

    uebernehmen() {
        const e = this.ergebnis;
        if (!e) return;
        // Längen auf ganze mm, mindestens 1 mm; Lage auf 1 mm
        const steps = e.steps.map(st => ({ length: Math.max(1, Math.round(st.length)), turn: st.turn }));
        const start = { x: Math.round(e.start.x), y: Math.round(e.start.y) };
        this.beenden();
        this.uebernehmenCb({ steps, start, direction: e.direction });
    }

    // --- Zeichnen -----------------------------------------------------------

    ctx() {
        const dpr = window.devicePixelRatio || 1;
        const c = this.tinte.getContext('2d');
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        return c;
    }

    breite(p) {
        return 1.4 + p * 3.6;
    }

    /** Strich mit Druck: kurze Kurvenstücke über die Mittelpunkte, Breite folgt dem Druck */
    strichMalen(c, punkte, farbe, abBei = 1) {
        if (punkte.length < 2) return;
        const sp = punkte.map(q => ({ ...this.view.worldToScreen(q.x, q.y), p: q.p ?? 0.5 }));
        c.strokeStyle = farbe;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        for (let i = Math.max(1, abBei); i < sp.length; i++) {
            const a = sp[i - 1], b = sp[i];
            const vorher = sp[i - 2] || a;
            const m0 = { x: (vorher.x + a.x) / 2, y: (vorher.y + a.y) / 2 };
            const m1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
            c.lineWidth = this.breite((a.p + b.p) / 2);
            c.beginPath();
            c.moveTo(i === 1 ? a.x : m0.x, i === 1 ? a.y : m0.y);
            c.quadraticCurveTo(a.x, a.y, m1.x, m1.y);
            if (i === sp.length - 1) c.lineTo(b.x, b.y);
            c.stroke();
        }
    }

    /** Beim Zeichnen nur das neue Stück malen (flüssig auch bei langen Strichen) */
    stueckZeichnen(z) {
        const c = this.ctx();
        this.strichMalen(c, z.punkte.slice(-3), this.tintenFarbe(), 1);
    }

    tintenFarbe() {
        return this.ergebnis && !this.zug ? 'rgba(52, 73, 94, 0.35)' : '#2c3e50';
    }

    zeichnen() {
        if (!this.aktiv) return;
        const c = this.ctx();
        c.clearRect(0, 0, this.tinte.width, this.tinte.height);
        const farbe = this.ergebnis ? 'rgba(52, 73, 94, 0.35)' : '#2c3e50';
        this.striche.forEach(s => this.strichMalen(c, s.punkte, farbe));
        if (this.zug) this.strichMalen(c, this.zug.punkte, '#2c3e50');

        // Erkanntes Profil darüber
        const e = this.ergebnis;
        if (!e) return;
        const pts = schrittePunkte(e.start, e.direction, e.steps).map(q => this.view.worldToScreen(q.x, q.y));
        c.strokeStyle = '#e67e22';
        c.lineWidth = 3;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.beginPath();
        pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
        c.stroke();
        c.fillStyle = '#e67e22';
        pts.forEach(q => {
            c.beginPath();
            c.arc(q.x, q.y, 4.5, 0, Math.PI * 2);
            c.fill();
        });
        // Biegewinkel an den Knicken
        c.font = '600 13px -apple-system, "Segoe UI", Roboto, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        e.steps.forEach((st, i) => {
            if (i === 0) return;
            const q = pts[i];
            const text = Math.abs(st.turn) > 170 ? 'U' : `${Math.round(Math.abs(st.turn))}°`;
            const w = c.measureText(text).width + 10;
            c.fillStyle = 'rgba(255, 255, 255, 0.9)';
            c.fillRect(q.x + 8, q.y - 20, w, 18);
            c.fillStyle = '#d35400';
            c.fillText(text, q.x + 8 + w / 2, q.y - 11);
        });
    }
}
