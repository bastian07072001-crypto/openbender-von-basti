/**
 * 📋 Skizze einfügen: Antwort aus der Claude-App (Projekt „Blechskizzen“,
 * Foto der Handskizze) als neue Profile ins Projekt übernehmen.
 *
 * Ablauf: Dialog öffnen → Zwischenablage lesen (iPad fragt mit „Einfügen“,
 * sonst ins Feld einfügen) → Vorschau je Blech mit Haken → Anlegen.
 * Das Anlegen selbst macht main.js (anlegen(bleche)), damit Projekt,
 * Editor und Liste zusammen nachgeführt werden.
 *
 * Rechnung und Format: SkizzenText.js, Anweisung für Claude: SkizzenAnweisung.js,
 * Beschreibung: docs/claude-blechskizzen.md
 */

import { skizzeAusText } from './SkizzenText.js';
import { schrittePunkte } from './SkizzenErkennung.js';
import { ANWEISUNG } from './SkizzenAnweisung.js';

const esc = (v) => String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Kleine Vorschau als SVG; offene Schenkel orange */
export function vorschauSvg(blech, breite = 150, hoehe = 100) {
    const p = schrittePunkte({ x: 0, y: 0 }, blech.direction, blech.steps);
    const xs = p.map(q => q.x), ys = p.map(q => q.y);
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    const w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1;
    const rand = 10;
    const s = Math.min((breite - 2 * rand) / w, (hoehe - 2 * rand) / h);
    const ox = (breite - w * s) / 2, oy = (hoehe - h * s) / 2;
    const X = (q) => (ox + (q.x - x0) * s).toFixed(1);
    const Y = (q) => (oy + (q.y - y0) * s).toFixed(1);
    const linien = blech.steps.map((_, i) => {
        const offen = blech.offen.includes(i);
        return `<line x1="${X(p[i])}" y1="${Y(p[i])}" x2="${X(p[i + 1])}" y2="${Y(p[i + 1])}" stroke="${offen ? '#e67e22' : '#2c3e50'}" stroke-width="${offen ? 3 : 2}" stroke-linecap="round"/>`;
    }).join('');
    return `<svg viewBox="0 0 ${breite} ${hoehe}" width="${breite}" height="${hoehe}" aria-hidden="true">${linien}</svg>`;
}

/** Kurzbeschreibung: Längen und Biegewinkel */
export function blechText(blech) {
    const laengen = blech.steps.map((s, i) => (blech.offen.includes(i) ? `${s.length}?` : `${s.length}`)).join(' · ');
    const winkel = blech.steps.slice(1).map((s, i) => (blech.umschlaege.includes(i + 1) ? 'U' : `${Math.round(Math.abs(s.turn))}°`)).join(' · ');
    return { laengen: `${laengen} mm`, winkel: winkel || '–' };
}

export class SkizzeEinfuegen {
    /**
     * options: { button, ui (ModuleUI: modal, toast), darf() → true | Meldung,
     *            anlegen(bleche) → Anzahl angelegt }
     */
    constructor(options) {
        this.o = options;
        if (options.button) options.button.addEventListener('click', () => this.oeffnen());
    }

    async oeffnen() {
        const erlaubt = this.o.darf ? this.o.darf() : true;
        if (erlaubt !== true) { this.o.ui.toast(erlaubt || 'Skizze einfügen geht gerade nicht.', 'warning', 5000); return; }

        let ergebnis = { bleche: [] };
        const html = `
            <p class="info-panel-desc">Foto der Skizze in der Claude-App im Projekt „Blechskizzen“ senden, den Block der Antwort kopieren und hier einfügen.</p>
            <textarea class="se-text" rows="4" placeholder="Block aus der Claude-App hier einfügen (lange tippen → Einfügen)" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
            <div class="se-zeile">
                <button type="button" class="dxf-btn se-lesen">📋 Aus Zwischenablage</button>
                <button type="button" class="dxf-btn se-anweisung" title="Einmal in der Claude-App als Projektanweisung einfügen">Anweisung für Claude kopieren</button>
            </div>
            <div class="se-meldung" role="status"></div>
            <div class="se-liste"></div>`;

        const auswerten = (body) => {
            const text = body.querySelector('.se-text').value;
            const meldung = body.querySelector('.se-meldung');
            const liste = body.querySelector('.se-liste');
            if (!text.trim()) { ergebnis = { bleche: [] }; meldung.textContent = ''; liste.innerHTML = ''; return; }
            ergebnis = skizzeAusText(text);
            meldung.textContent = ergebnis.fehler || `${ergebnis.bleche.length} ${ergebnis.bleche.length === 1 ? 'Blech' : 'Bleche'} erkannt. Haken weg bei allem, was nicht angelegt werden soll.`;
            meldung.classList.toggle('se-fehler', !!ergebnis.fehler && ergebnis.bleche.length === 0);
            liste.innerHTML = ergebnis.bleche.map((b, i) => {
                const t = blechText(b);
                const offen = b.offen.length ? `<div class="se-offen">${b.offen.length} ${b.offen.length === 1 ? 'Länge' : 'Längen'} offen (orange)</div>` : '';
                const stueck = b.cutlist.length ? `<div class="se-klein">Stückliste: ${b.cutlist.map(c => `${c.quantity} × ${String(c.length).replace('.', ',')} m`).join(', ')}</div>` : '';
                const hinweis = b.hinweise.map(h => `<div class="se-hinweis">⚠ ${esc(h)}</div>`).join('');
                return `<label class="se-blech">
                    <input type="checkbox" data-blech="${i}" checked>
                    <span class="se-bild">${vorschauSvg(b)}</span>
                    <span class="se-info"><strong>${esc(b.name)}</strong>
                        <div class="se-klein">Längen: ${esc(t.laengen)}</div>
                        <div class="se-klein">Biegewinkel: ${esc(t.winkel)}</div>
                        ${offen}${stueck}${hinweis}</span>
                </label>`;
            }).join('');
        };

        const lesen = async (body, leise) => {
            try {
                if (!navigator.clipboard || !navigator.clipboard.readText) throw new Error('keine Zwischenablage');
                const text = await navigator.clipboard.readText();
                if (text && text.trim()) {
                    body.querySelector('.se-text').value = text;
                    auswerten(body);
                } else if (!leise) this.o.ui.toast('Die Zwischenablage ist leer.', 'warning');
            } catch (e) {
                if (!leise) this.o.ui.toast('Zwischenablage nicht lesbar. Bitte lange ins Feld tippen und „Einfügen“ wählen.', 'warning', 5000);
            }
        };

        const wahl = await this.o.ui.modal({
            title: '📋 Skizze einfügen',
            html,
            wide: true,
            buttons: [{ label: 'Abbrechen', value: false }, { label: 'Anlegen', value: true, primary: true }],
            onOpen: (body) => {
                const feld = body.querySelector('.se-text');
                feld.addEventListener('input', () => auswerten(body));
                body.querySelector('.se-lesen').addEventListener('click', () => lesen(body, false));
                body.querySelector('.se-anweisung').addEventListener('click', async () => {
                    try {
                        await navigator.clipboard.writeText(ANWEISUNG);
                        this.o.ui.toast('Anweisung kopiert. In der Claude-App: Projekt „Blechskizzen“ → Anweisungen → einfügen.', 'info', 6000);
                    } catch (e) {
                        feld.value = ANWEISUNG;
                        feld.select();
                        this.o.ui.toast('Kopieren ging nicht. Die Anweisung steht jetzt im Feld zum Markieren und Kopieren.', 'warning', 6000);
                    }
                });
                // Zwischenablage gleich versuchen (iPad zeigt dazu „Einfügen“)
                lesen(body, true);
            },
            beforeClose: (value, body) => {
                if (!value) return true;
                const gewaehlt = [...body.querySelectorAll('[data-blech]')].filter(c => c.checked).map(c => Number(c.dataset.blech));
                if (!ergebnis.bleche.length || !gewaehlt.length) {
                    this.o.ui.toast(ergebnis.bleche.length ? 'Kein Blech angehakt.' : (ergebnis.fehler || 'Zuerst den Block aus der Claude-App einfügen.'), 'warning', 5000);
                    return false;
                }
                ergebnis.gewaehlt = gewaehlt;
                return true;
            }
        });
        if (!wahl) return 0;
        const bleche = ergebnis.gewaehlt.map(i => ergebnis.bleche[i]);
        return this.o.anlegen(bleche);
    }
}
