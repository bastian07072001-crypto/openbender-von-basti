/**
 * „Was willst du kanten?“: Auswahl beim Knopf „+ Neues Blech“ als grosse
 * Kacheln. Drei Gruppen: selbst zeichnen, Vorlagen (eigene und aus Modulen),
 * Bauteile mit eigenem Rechner (Dokumentarten der Module).
 *
 * Hier entsteht nur die Auswahl. Anlegen macht main.js (neuesAusmass).
 */
import { escapeHtml } from '../modules/ModuleUI.js';

// Bilder der festen Kacheln: Blech dunkel, Zutat in Kupfer (Klasse kk)
const bild = (inhalt) => `<svg viewBox="0 0 96 64" aria-hidden="true">${inhalt}</svg>`;
const BILDER = {
    frei: bild('<path d="M12 50V38h34l28-20 10 4"/><circle class="kp" cx="12" cy="38" r="3.5"/><circle class="kp" cx="46" cy="38" r="3.5"/><circle class="kp" cx="74" cy="18" r="3.5"/>'),
    stift: bild('<path d="M10 46c1-5 0-9 1-13 8 2 15-1 24 0 7-4 12-9 19-13"/><path class="kk" d="M56 24l2-8 18-13 6 7-18 13-8 1z"/>'),
    foto: bild('<path d="M26 6h34l10 10v42H26z"/><path d="M60 6v10h10"/><path class="kk" d="M34 46V36h14l12-9"/>'),
    ordner: bild('<path d="M16 52V14h22l6 7h36v31z"/><path class="kk" d="M30 42v-8h18l12-6"/>')
};

const kachelHtml = (k) => `<button type="button" class="bk-kachel" data-kachel="${escapeHtml(k.id)}">
        <span class="bk-bild">${k.bild}</span>
        <span class="bk-name">${escapeHtml(k.name)}</span>
        ${k.text ? `<span class="bk-text">${escapeHtml(k.text)}</span>` : ''}
    </button>`;

/**
 * ctx: { ui (ModuleUI),
 *        vorlagen: [{ key, name, bild }], vorlagenOrdner (true: Ordner noch nicht gelesen),
 *        arten: Dokumentarten der Module [{ id, name, description, icon, image }] }
 * Promise: { art: 'frei' | 'stift' | 'foto' | 'vorlage' | 'typ', key?, typ? } oder null
 */
export function bauteilWaehlen({ ui, vorlagen = [], vorlagenOrdner = false, arten = [] }) {
    const eigene = vorlagen.map(v => ({ id: `vorlage:${v.key}`, name: v.name, bild: v.bild }));
    if (!eigene.length && vorlagenOrdner) {
        eigene.push({ id: 'vorlage:', name: 'Aus dem Ordner', text: 'Vorlagen aus dem Speicherordner', bild: BILDER.ordner });
    }
    const gruppen = [
        {
            titel: 'Selbst zeichnen',
            kacheln: [
                { id: 'frei', name: 'Freies Blech', text: 'Schenkel für Schenkel', bild: BILDER.frei },
                { id: 'stift', name: 'Mit dem Stift', text: 'grob skizzieren, App macht es gerade', bild: BILDER.stift },
                { id: 'foto', name: 'Foto-Skizze', text: 'Skizze aus der Claude-App einfügen', bild: BILDER.foto }
            ]
        },
        {
            titel: 'Deine Vorlagen',
            kacheln: eigene,
            leer: 'Noch keine Vorlage. Zeichne ein Blech, das du oft brauchst, und wähle dann Mehr → „Als Vorlage speichern“. Es steht danach hier als Kachel.'
        },
        {
            titel: 'Bauteile mit eigenem Rechner',
            kacheln: arten.map(t => ({
                id: `typ:${t.id}`,
                name: t.name,
                text: t.tileText || t.description,
                bild: t.image || `<span class="bk-zeichen">${escapeHtml(t.icon || '')}</span>`
            }))
        }
    ].filter(g => g.kacheln.length || g.leer);

    let wahl = null;
    return ui.modal({
        title: 'Was willst du kanten?',
        className: 'bk-dialog',
        wide: true,
        html: gruppen.map(g => `<section class="bk-gruppe"><h3>${escapeHtml(g.titel)}</h3>
            ${g.kacheln.length ? `<div class="bk-raster">${g.kacheln.map(kachelHtml).join('')}</div>` : `<p class="bk-leer">${escapeHtml(g.leer)}</p>`}</section>`).join(''),
        buttons: [{ label: 'Abbrechen', value: null }],
        onOpen: (body, close) => {
            body.addEventListener('click', (e) => {
                const k = e.target.closest('.bk-kachel');
                if (!k) return;
                const id = k.dataset.kachel;
                if (id.startsWith('vorlage:')) wahl = { art: 'vorlage', key: id.slice(8) || null };
                else if (id.startsWith('typ:')) wahl = { art: 'typ', typ: id.slice(4) };
                else wahl = { art: id };
                close(wahl);
            });
            const erste = body.querySelector('.bk-kachel');
            if (erste) erste.focus({ preventScroll: true });
        }
    }).then(() => wahl);
}
