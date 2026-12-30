import { BaustellenSpeicher, baustellenInfo, baustellenName, istSicherung, SICHERUNG_FORMAT } from '../storage/BaustellenSpeicher.js';
import { isProjectFile } from '../models/ProjectStore.js';
import { symbol } from '../ui/Symbole.js';
import { profileThumbnail } from './FileBrowserController.js';
import { UserTemplates } from '../templates/UserTemplates.js';
import { Toast } from '../utils/Toast.js';

/**
 * Baustellen-Übersicht (Startseite). Eine Baustelle ist ein Projekt mit
 * seinen Blechen. Beim Start der App erscheint immer die Übersicht; erst nach
 * dem Anlegen oder Wählen einer Baustelle kommt die bekannte Oberfläche.
 * "Baustellen" in der Reiterleiste führt zurück.
 *
 * Gespeichert wird automatisch: jede Änderung landet über den Autosave
 * (main.js) mit schreiben(data) in der offenen Baustelle (BaustellenSpeicher,
 * IndexedDB). Der bisherige Autosave im localStorage bleibt als Notanker und
 * merkt sich, zu welcher Baustelle er gehört.
 *
 * ctx (von main.js):
 *   ui                   ModuleUI (modal, prompt, confirm)
 *   laden(data, name)    Projektdatei in die Oberfläche laden
 *   neu(name)            leeres Projekt mit Projektname beginnen
 *   projektName(name)    Projektname der offenen Baustelle ändern
 *   sichern()            -> Promise  aktuellen Stand jetzt speichern (Autosave)
 *   lokalMerken(data)    Stand in den localStorage-Autosave schreiben (ohne Datenbank)
 *   geoeffnet(name)      Oberfläche zeigt nun diese Baustelle (Titel, Knopf)
 */
const AKTIV_KEY = 'openbender.baustelle';
const MIGRIERT_KEY = 'openbender.baustellen.migriert';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* nur Komfort */ } };
const ohneZeit = (data) => JSON.stringify({ ...(data || {}), timestamp: undefined });

function wann(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    const uhr = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const heute = new Date();
    const tag = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((tag(heute) - tag(d)) / 86400000);
    if (diff === 0) return `heute, ${uhr}`;
    if (diff === 1) return `gestern, ${uhr}`;
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function dateiname(text) {
    return String(text || 'baustelle').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim() || 'baustelle';
}

function herunterladen(inhalt, name) {
    const blob = new Blob([JSON.stringify(inhalt, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export class BaustellenController {
    constructor(ctx) {
        this.ctx = ctx;
        this.aktuell = null;      // { id, created } der Baustelle in der Oberfläche
        this.liste = [];
        this.fehler = null;
        this.el = document.getElementById('baustellen');
        this.listeEl = this.el.querySelector('.bs-liste');
        this.suche = this.el.querySelector('.bs-suche');
        this.datei = this.el.querySelector('.bs-datei');
        this.knopf = document.getElementById('btn-baustellen');
        this.initEvents();
    }

    initEvents() {
        this.el.addEventListener('click', (e) => {
            const b = e.target.closest('[data-bs]');
            if (!b) return;
            const id = b.closest('[data-id]') ? b.closest('[data-id]').dataset.id : null;
            const aktion = b.dataset.bs;
            if (aktion === 'neu') this.neuAnlegen();
            else if (aktion === 'datei') { this.datei.value = ''; this.datei.click(); }
            else if (aktion === 'sichern') this.alleSichern();
            else if (aktion === 'oeffnen' && id) this.oeffnen(id);
            else if (aktion === 'mehr' && id) this.menue(id);
        });
        this.suche.addEventListener('input', () => this.render());
        this.datei.addEventListener('change', () => this.dateiGewaehlt());
        if (this.knopf) this.knopf.addEventListener('click', () => this.zeigen());
        // Tastenkürzel (Strg+Z, Entf …) nicht an den verdeckten Editor geben
        window.addEventListener('keydown', (e) => {
            if (!this.istOffen()) return;
            if (e.target.closest && e.target.closest('input, textarea, select, .module-dialog-overlay')) return;
            if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'Delete' || e.key === 'Backspace') {
                e.stopPropagation();
                e.preventDefault();
            }
        }, true);
    }

    istOffen() {
        return !this.el.classList.contains('hidden');
    }

    /**
     * Start: Stand aus dem localStorage-Autosave (stand) mit der Datenbank
     * abgleichen. Beim allerersten Start wird der bisherige Stand die erste
     * Baustelle, damit nichts verloren geht. Danach die Übersicht zeigen.
     */
    async start(stand, etwasDa) {
        document.body.classList.add('mit-baustellen');
        try {
            const aktivId = lsGet(AKTIV_KEY);
            if (aktivId && isProjectFile(stand)) {
                const rec = await BaustellenSpeicher.holen(aktivId);
                if (rec) {
                    // letzter Stand kam evtl. nicht mehr in die Datenbank (Seite geschlossen)
                    if (ohneZeit(rec.data) !== ohneZeit(stand)) {
                        rec.data = stand;
                        rec.modified = Date.now();
                        await BaustellenSpeicher.speichern(rec);
                    }
                    this.aktuell = { id: rec.id, created: rec.created };
                } else {
                    lsSet(AKTIV_KEY, null);
                }
            } else if (!lsGet(MIGRIERT_KEY) && etwasDa && isProjectFile(stand)) {
                const rec = await this.anlegen(stand);
                this.aktuell = { id: rec.id, created: rec.created };
                lsSet(AKTIV_KEY, rec.id);
                Toast.show(`Dein bisheriger Stand ist jetzt die Baustelle „${baustellenName(stand)}“.`, 'info', 6000);
            }
            lsSet(MIGRIERT_KEY, '1');
        } catch (e) {
            this.fehler = e;
        }
        if (this.aktuell) this.ctx.geoeffnet(this.nameVon(stand));
        await this.zeigen({ sichern: false });
    }

    nameVon(data) {
        return baustellenName(data);
    }

    async anlegen(data) {
        const jetzt = Date.now();
        const rec = { id: BaustellenSpeicher.neueId(), created: jetzt, modified: jetzt, data };
        await BaustellenSpeicher.speichern(rec);
        BaustellenSpeicher.dauerhaft();
        return rec;
    }

    /** Vom Autosave: Stand der offenen Baustelle speichern */
    async schreiben(data) {
        if (!this.aktuell) return;
        const rec = { id: this.aktuell.id, created: this.aktuell.created, modified: Date.now(), data };
        try {
            await BaustellenSpeicher.speichern(rec);
            this.schreibFehler = false;
        } catch (e) {
            if (!this.schreibFehler) Toast.show('Baustelle konnte auf dem Gerät nicht gespeichert werden: ' + (e.message || e) + '. Bitte zur Sicherheit „Speichern“ (Datei) verwenden.', 'warning', 9000);
            this.schreibFehler = true;
        }
        if (this.knopf) this.ctx.geoeffnet(baustellenName(data));
    }

    // --- Übersicht ------------------------------------------------------------

    async zeigen({ sichern = true } = {}) {
        if (sichern && this.aktuell) {
            try { await this.ctx.sichern(); } catch (e) { /* Meldung kommt von schreiben() */ }
        }
        try {
            this.liste = await BaustellenSpeicher.alle();
            this.fehler = null;
        } catch (e) {
            this.fehler = e;
            this.liste = [];
        }
        this.suche.value = '';
        this.render();
        this.el.classList.remove('hidden');
        document.body.classList.add('baustellen-offen');
        this.el.scrollTop = 0;
    }

    verbergen() {
        this.el.classList.add('hidden');
        document.body.classList.remove('baustellen-offen');
    }

    render() {
        const anzahl = this.el.querySelector('.bs-anzahl');
        if (anzahl) anzahl.textContent = this.liste.length ? `(${this.liste.length})` : '';
        this.suche.hidden = this.liste.length < 4;
        if (this.fehler) {
            this.listeEl.innerHTML = `<div class="bs-leer"><p><strong>Die Baustellen auf diesem Gerät sind nicht lesbar.</strong></p>
                <p>${esc(this.fehler.message || this.fehler)}</p><p>Im privaten Fenster oder bei gesperrten Website-Daten speichert der Browser nichts. Du kannst trotzdem eine Baustelle anlegen und mit „Speichern“ als Datei sichern.</p></div>`;
            return;
        }
        if (!this.liste.length) {
            this.listeEl.innerHTML = `<div class="bs-leer"><p class="bs-leer-gross">Noch keine Baustelle.</p>
                <p>Lege mit <strong>+ Neue Baustelle</strong> die erste an. Darin zeichnest du dann die Bleche.</p></div>`;
            return;
        }
        const woerter = this.suche.value.toLowerCase().split(/\s+/).filter(Boolean);
        const treffer = this.liste.map(rec => ({ rec, info: baustellenInfo(rec.data) }))
            .filter(({ info }) => woerter.every(w => `${info.name} ${info.nr}`.toLowerCase().includes(w)));
        if (!treffer.length) {
            this.listeEl.innerHTML = '<div class="bs-leer"><p>Keine Baustelle gefunden.</p></div>';
            return;
        }
        this.listeEl.innerHTML = treffer.map(({ rec, info }) => {
            const offen = this.aktuell && this.aktuell.id === rec.id;
            const zeile = [info.nr ? `Nr. ${info.nr}` : '', `${info.anzahl} ${info.anzahl === 1 ? 'Blech' : 'Bleche'}`].filter(Boolean).join(' · ');
            return `<div class="bs-karte${offen ? ' bs-offen' : ''}" data-id="${esc(rec.id)}">
                <button type="button" class="bs-oeffnen" data-bs="oeffnen" title="Baustelle öffnen">
                    <span class="bs-thumb fb-thumb">${info.profil ? profileThumbnail({ profile: info.profil }) : '<span class="bs-thumb-leer">–</span>'}</span>
                    <span class="bs-text">
                        <strong>${esc(info.name)}</strong>
                        <span>${esc(zeile)}</span>
                        <span class="bs-wann">${offen ? 'zuletzt offen · ' : ''}bearbeitet ${esc(wann(rec.modified))}</span>
                    </span>
                </button>
                <button type="button" class="bs-mehr" data-bs="mehr" title="Umbenennen, kopieren, als Datei speichern, löschen" aria-label="Weitere Aktionen">${symbol('mehr')}</button>
            </div>`;
        }).join('');
    }

    // --- Aktionen ------------------------------------------------------------------

    async oeffnen(id) {
        // dieselbe Baustelle wie in der Oberfläche: nur zurück (Verlauf, Tab bleiben)
        if (this.aktuell && this.aktuell.id === id) {
            this.verbergen();
            return;
        }
        let rec;
        try { rec = await BaustellenSpeicher.holen(id); } catch (e) { rec = null; }
        if (!rec || !isProjectFile(rec.data)) {
            Toast.show('Diese Baustelle lässt sich nicht öffnen.', 'warning', 5000);
            return;
        }
        this.ctx.laden(rec.data, baustellenName(rec.data));
        this.aktuell = { id: rec.id, created: rec.created };
        lsSet(AKTIV_KEY, rec.id);
        this.ctx.lokalMerken(rec.data);
        this.ctx.geoeffnet(baustellenName(rec.data));
        this.verbergen();
    }

    async neuAnlegen() {
        const werte = await this.ctx.ui.prompt({
            title: 'Neue Baustelle',
            okLabel: 'Anlegen',
            fields: [{ key: 'name', label: 'Projektname', type: 'text', value: '', help: 'z.B. „EFH Huber, Gaube Süd“. Steht später auch im PDF.' }]
        });
        if (!werte) return;
        const name = String(werte.name || '').trim();
        if (!name) {
            Toast.show('Bitte einen Projektnamen eingeben.', 'warning', 4000);
            return this.neuAnlegen();
        }
        this.ctx.neu(name);
        try {
            const rec = await this.anlegen(this.ctx.stand());
            this.aktuell = { id: rec.id, created: rec.created };
            lsSet(AKTIV_KEY, rec.id);
            this.ctx.lokalMerken(rec.data);
        } catch (e) {
            this.aktuell = null;
            Toast.show('Baustelle konnte auf dem Gerät nicht gespeichert werden: ' + (e.message || e), 'warning', 8000);
        }
        this.ctx.geoeffnet(name);
        this.verbergen();
    }

    /** Projektdatei (Öffnen) als neue Baustelle anlegen und öffnen */
    async dateiAlsBaustelle(data, name) {
        if (this.aktuell) {
            try { await this.ctx.sichern(); } catch (e) { /* Meldung kommt von schreiben() */ }
        }
        // ohne Projektname: Dateiname nehmen
        const kopie = JSON.parse(JSON.stringify(data));
        kopie.project = kopie.project || {};
        if (!String(kopie.project.projectName || '').trim() && !String(kopie.project.projectNumber || '').trim() && name) {
            kopie.project.projectName = String(name).replace(/\.json$/i, '');
        }
        let rec;
        try {
            rec = await this.anlegen(kopie);
        } catch (e) {
            Toast.show('Baustelle konnte auf dem Gerät nicht gespeichert werden: ' + (e.message || e), 'warning', 8000);
            this.ctx.laden(kopie, name);
            this.verbergen();
            return;
        }
        this.aktuell = null;
        await this.oeffnen(rec.id);
        Toast.show(`Datei als neue Baustelle „${baustellenName(kopie)}“ angelegt.`, 'info', 5000);
    }

    async dateiGewaehlt() {
        const file = this.datei.files && this.datei.files[0];
        if (!file) return;
        let data;
        try {
            data = JSON.parse(await file.text());
        } catch (e) {
            Toast.show('Die Datei ist keine OpenBender-Datei (kein gültiges JSON).', 'warning', 6000);
            return;
        }
        if (istSicherung(data)) await this.sicherungEinlesen(data);
        else if (isProjectFile(data)) await this.dateiAlsBaustelle(data, file.name);
        else Toast.show('Die Datei ist weder ein OpenBender-Projekt noch eine Baustellen-Sicherung.', 'warning', 6000);
    }

    async menue(id) {
        const rec = this.liste.find(r => r.id === id);
        if (!rec) return;
        const name = baustellenName(rec.data);
        const wahl = await this.ctx.ui.modal({
            title: name,
            html: '<p class="info-panel-desc">Was möchtest du mit der Baustelle machen?</p>',
            buttons: [
                { label: 'Umbenennen', value: 'umbenennen' },
                { label: 'Kopieren', value: 'kopieren' },
                { label: 'Als Datei', value: 'datei' },
                { label: 'Löschen', value: 'loeschen' }
            ]
        });
        if (wahl === 'umbenennen') await this.umbenennen(rec);
        else if (wahl === 'kopieren') await this.kopieren(rec);
        else if (wahl === 'datei') herunterladen(rec.data, `${dateiname(name)}.json`);
        else if (wahl === 'loeschen') await this.loeschen(rec);
    }

    async umbenennen(rec) {
        const alt = String((rec.data.project || {}).projectName || '');
        const werte = await this.ctx.ui.prompt({
            title: 'Baustelle umbenennen',
            okLabel: 'Übernehmen',
            fields: [{ key: 'name', label: 'Projektname', type: 'text', value: alt }]
        });
        if (!werte) return;
        const name = String(werte.name || '').trim();
        if (!name || name === alt) return;
        if (this.aktuell && this.aktuell.id === rec.id) {
            // offene Baustelle: über die Oberfläche, der Autosave schreibt sie
            this.ctx.projektName(name);
            await this.ctx.sichern();
        } else {
            rec.data.project = { ...(rec.data.project || {}), projectName: name };
            rec.modified = Date.now();
            await BaustellenSpeicher.speichern(rec);
        }
        await this.zeigen({ sichern: false });
    }

    async kopieren(rec) {
        const data = JSON.parse(JSON.stringify(rec.data));
        data.project = { ...(data.project || {}), projectName: `${baustellenName(rec.data)} (Kopie)` };
        await this.anlegen(data);
        await this.zeigen({ sichern: false });
        Toast.show(`Kopie „${data.project.projectName}“ angelegt.`, 'info', 4000);
    }

    async loeschen(rec) {
        const name = baustellenName(rec.data);
        const info = baustellenInfo(rec.data);
        if (!(await this.ctx.ui.confirm('Baustelle löschen?',
            `„${name}“ mit ${info.anzahl} ${info.anzahl === 1 ? 'Blech' : 'Blechen'} wird von diesem Gerät gelöscht. Das lässt sich nicht rückgängig machen. Gespeicherte Dateien und Sicherungen bleiben unverändert.`))) return;
        await BaustellenSpeicher.loeschen(rec.id);
        if (this.aktuell && this.aktuell.id === rec.id) {
            this.aktuell = null;
            lsSet(AKTIV_KEY, null);
        }
        await this.zeigen({ sichern: false });
        Toast.show(`Baustelle „${name}“ gelöscht.`, 'info', 4000);
    }

    async alleSichern() {
        let liste;
        try { liste = await BaustellenSpeicher.alle(); } catch (e) { liste = []; }
        if (!liste.length) {
            Toast.show('Es gibt noch keine Baustelle zum Sichern.', 'info', 4000);
            return;
        }
        const d = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const vorlagen = await UserTemplates.sicherung();
        herunterladen({ format: SICHERUNG_FORMAT, version: 1, exportiert: d.toISOString(), baustellen: liste, ...(vorlagen.length ? { vorlagen } : {}) },
            `Baustellen-Sicherung_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`);
        Toast.show(`${liste.length} ${liste.length === 1 ? 'Baustelle' : 'Baustellen'} in eine Datei gesichert. Am besten in „Dateien“ / OneDrive ablegen.`, 'info', 6000);
    }

    /** Sicherung einlesen: neue Baustellen dazu, vorhandene nur durch einen neueren Stand ersetzen */
    async sicherungEinlesen(data) {
        let neu = 0, ersetzt = 0, gleich = 0;
        for (const rec of data.baustellen) {
            if (!rec || typeof rec.id !== 'string' || !isProjectFile(rec.data)) continue;
            const vorhanden = await BaustellenSpeicher.holen(rec.id);
            if (!vorhanden) neu++;
            else if ((rec.modified || 0) > (vorhanden.modified || 0)) ersetzt++;
            else { gleich++; continue; }
            await BaustellenSpeicher.speichern({ id: rec.id, created: rec.created || Date.now(), modified: rec.modified || Date.now(), data: rec.data });
            // Stand der offenen Baustelle wurde ersetzt: beim Antippen neu laden
            if (this.aktuell && this.aktuell.id === rec.id) {
                this.aktuell = null;
                lsSet(AKTIV_KEY, null);
            }
        }
        const vorlagen = await UserTemplates.einlesen(data.vorlagen);
        await this.zeigen({ sichern: false });
        const teile = [`${neu} neu`, ersetzt ? `${ersetzt} durch neueren Stand ersetzt` : '', gleich ? `${gleich} schon aktuell` : '', vorlagen ? `${vorlagen} ${vorlagen === 1 ? 'Vorlage' : 'Vorlagen'}` : ''].filter(Boolean);
        Toast.show(`Sicherung eingelesen: ${teile.join(', ')}.`, 'info', 6000);
    }
}
