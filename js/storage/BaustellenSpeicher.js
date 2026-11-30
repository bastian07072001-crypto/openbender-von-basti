/**
 * Baustellen auf dem Gerät (IndexedDB des Browsers).
 *
 * Eine Baustelle ist ein OpenBender-Projekt: Datensatz { id, created,
 * modified, data }, data = Projektdatei wie beim Speichern als JSON
 * (ProjectStore.toFile). Name und Projekt-Nr. stehen in data.project
 * (projectName, projectNumber) und werden nicht doppelt gehalten.
 *
 * Gilt nur für diesen Browser auf diesem Gerät. Eigene Datenbank, damit die
 * bestehende Datenbank "openbender" (Verweis auf den Speicherordner) nicht
 * angefasst wird.
 */
import { readProjectFile } from '../models/ProjectStore.js';

const DB_NAME = 'openbender-baustellen';
const STORE = 'baustellen';

let dbPromise = null;
function openDb() {
    if (!dbPromise) {
        dbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
            req.onblocked = () => reject(new Error('Datenbank blockiert'));
        });
        dbPromise.catch(() => { dbPromise = null; });
    }
    return dbPromise;
}

async function tx(mode, fn) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const store = t.objectStore(STORE);
        let result;
        const req = fn(store);
        if (req) req.onsuccess = () => { result = req.result; };
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('abgebrochen'));
    });
}

export const BaustellenSpeicher = {
    verfuegbar() {
        try { return typeof indexedDB !== 'undefined' && !!indexedDB; } catch (e) { return false; }
    },

    /** Alle Baustellen, zuletzt bearbeitete zuerst */
    async alle() {
        const liste = await tx('readonly', s => s.getAll()) || [];
        return liste.sort((a, b) => (b.modified || 0) - (a.modified || 0));
    },

    async holen(id) {
        return (await tx('readonly', s => s.get(id))) || null;
    },

    async speichern(rec) {
        await tx('readwrite', s => s.put(rec));
        return rec;
    },

    async loeschen(id) {
        await tx('readwrite', s => s.delete(id));
    },

    neueId() {
        return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    },

    /** Browser bitten, die Daten nicht von selbst zu löschen (wo unterstützt) */
    async dauerhaft() {
        try {
            if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
        } catch (e) { /* nicht unterstützt */ }
        return false;
    }
};

/** Anzeigename einer Baustelle aus der Projektdatei */
export function baustellenName(data) {
    const p = (data && data.project) || {};
    const name = String(p.projectName || '').trim();
    if (name) return name;
    const nr = String(p.projectNumber || '').trim();
    return nr ? `Projekt ${nr}` : 'Ohne Namen';
}

/** Angaben für die Kachel: Name, Projekt-Nr., Anzahl Bleche, erstes Blechprofil */
export function baustellenInfo(data) {
    const p = (data && data.project) || {};
    let eintraege = [];
    try { eintraege = readProjectFile(data || {}).entries; } catch (e) { eintraege = []; }
    const erstesProfil = eintraege.find(e => (e.type || 'profile') === 'profile' && e.profile && (e.profile.segments || []).length > 0);
    return {
        name: baustellenName(data),
        nr: String(p.projectNumber || '').trim(),
        anzahl: eintraege.length,
        profil: erstesProfil ? erstesProfil.profile : null
    };
}

/** Datei mit allen Baustellen (Sicherung) erkennen */
export const SICHERUNG_FORMAT = 'openbender-baustellen';
export function istSicherung(data) {
    return !!data && data.format === SICHERUNG_FORMAT && Array.isArray(data.baustellen);
}
