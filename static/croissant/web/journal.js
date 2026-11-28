export const FORMAT = "croissant-calc/bakes";
export const VERSION = 1;
export const MEASURES = [
    { key: "doughMass", group: "dough", unit: "g", step: 1, predicts: "doughMass" },
    { key: "doughTempOut", group: "dough", unit: "°C", step: 0.5 },
    { key: "doughTempStart", group: "lamination", unit: "°C", step: 0.5 },
    { key: "butterTemp", group: "lamination", unit: "°C", step: 0.5 },
    { key: "roomTemp", group: "lamination", unit: "°C", step: 0.5 },
    { key: "restMinutes", group: "lamination", unit: "min", step: 5 },
    { key: "stripHeight", group: "lamination", unit: "cm", step: 0.5, predicts: "stripHeight" },
    { key: "stripLength", group: "lamination", unit: "cm", step: 0.5, predicts: "stripLength" },
    { key: "croissants", group: "yield", unit: "", step: 1, predicts: "croissants" },
    { key: "pac", group: "yield", unit: "", step: 1, predicts: "pac" },
    { key: "discardGrams", group: "yield", unit: "g", step: 1, predicts: "trimmedGrams" },
    { key: "pieceGrams", group: "yield", unit: "g", step: 1, predicts: "pieceGrams" },
    { key: "proofTemp", group: "bake", unit: "°C", step: 0.5 },
    { key: "proofHours", group: "bake", unit: "h", step: 0.25 },
    { key: "ovenSet", group: "bake", unit: "°C", step: 5 },
    { key: "ovenMeasured", group: "bake", unit: "°C", step: 1 },
    { key: "bakeMinutes", group: "bake", unit: "min", step: 1 },
];
export const emptyMeasured = () => Object.fromEntries(MEASURES.map((m) => [m.key, null]));
export function predictionOf(plan) {
    return {
        feasible: plan.feasible,
        croissants: plan.allocation.croissants,
        pac: plan.allocation.pac,
        croissantGrams: plan.croissant.grams,
        trimmedGrams: plan.trimmedGrams,
        layers: plan.layers,
        strips: plan.strips,
        strip: { ...plan.strip },
        butterSheet: { ...plan.butterSheet },
    };
}
export function predictedFor(key, b) {
    const p = b.predicted;
    switch (key) {
        case "doughMass": return b.params.doughMass;
        case "stripHeight": return p.strip.height;
        case "stripLength": return p.strip.length;
        case "croissants": return p.croissants;
        case "pac": return p.pac;
        case "discardGrams": return p.trimmedGrams;
        case "pieceGrams": return p.croissantGrams ?? null;
        default: return null;
    }
}
const newId = () => typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export function newBake(inputs, params, plan, now = new Date()) {
    const iso = now.toISOString();
    return {
        id: newId(),
        date: iso,
        createdAt: iso,
        updatedAt: iso,
        inputs: structuredClone(inputs),
        params: structuredClone(params),
        predicted: predictionOf(plan),
        measured: emptyMeasured(),
        foldTemps: Array.from({ length: params.turns.length + 1 }, () => null),
        rating: null,
        notes: "",
    };
}
export function parseNumber(s) {
    const v = s.trim().replace(",", ".");
    if (v === "")
        return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}
export const exportFile = (bakes, now = new Date()) => ({
    format: FORMAT,
    version: VERSION,
    exportedAt: now.toISOString(),
    bakes,
});
export const exportName = (now = new Date()) => `croissant-bakes-${now.toISOString().slice(0, 10)}.json`;
const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const isDate = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));
function readBake(v) {
    if (!isObj(v))
        return null;
    if (typeof v.id !== "string" || !v.id)
        return null;
    if (!isDate(v.date) || !isDate(v.createdAt) || !isDate(v.updatedAt))
        return null;
    if (!isObj(v.inputs) || !isObj(v.params) || !isObj(v.predicted))
        return null;
    const m = isObj(v.measured) ? v.measured : {};
    const measured = emptyMeasured();
    for (const { key } of MEASURES)
        measured[key] = num(m[key]);
    const rating = num(v.rating);
    const turns = Array.isArray(v.params.turns) ? v.params.turns.length : 0;
    const temps = Array.isArray(v.foldTemps) ? v.foldTemps : [];
    return {
        id: v.id,
        date: v.date,
        createdAt: v.createdAt,
        updatedAt: v.updatedAt,
        inputs: v.inputs,
        params: v.params,
        predicted: v.predicted,
        measured,
        foldTemps: Array.from({ length: turns + 1 }, (_, i) => num(temps[i])),
        rating: rating !== null && rating >= 1 && rating <= 5 ? Math.round(rating) : null,
        notes: typeof v.notes === "string" ? v.notes : "",
    };
}
export function parseImport(text) {
    let data;
    try {
        data = JSON.parse(text);
    }
    catch {
        return { ok: false, error: "json" };
    }
    if (!isObj(data) || data.format !== FORMAT || !Array.isArray(data.bakes))
        return { ok: false, error: "format" };
    if (typeof data.version !== "number" || data.version > VERSION)
        return { ok: false, error: "version" };
    const bakes = data.bakes.map(readBake).filter((b) => b !== null);
    return { ok: true, bakes, skipped: data.bakes.length - bakes.length };
}
export function mergeBakes(here, incoming) {
    const byId = new Map(here.map((b) => [b.id, b]));
    const write = [];
    let added = 0;
    let updated = 0;
    let unchanged = 0;
    for (const b of incoming) {
        const mine = byId.get(b.id);
        if (!mine)
            added++;
        else if (Date.parse(b.updatedAt) > Date.parse(mine.updatedAt))
            updated++;
        else {
            unchanged++;
            continue;
        }
        byId.set(b.id, b);
        write.push(b);
    }
    return { write, added, updated, unchanged };
}
function canonical(v) {
    if (typeof v === "number")
        return Math.round(v * 1e6) / 1e6;
    if (Array.isArray(v))
        return v.map(canonical);
    if (v && typeof v === "object")
        return Object.fromEntries(Object.keys(v)
            .filter((k) => v[k] !== undefined)
            .sort()
            .map((k) => [k, canonical(v[k])]));
    return v;
}
export function recipeId(params, liquids) {
    const text = JSON.stringify(canonical({ params, liquids }));
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0").slice(0, 6);
}
export const recipeOf = (b) => recipeId(b.params, b.inputs.liquids);
export function runNumbers(bakes) {
    const groups = new Map();
    for (const b of bakes) {
        const k = recipeOf(b);
        groups.set(k, [...(groups.get(k) ?? []), b]);
    }
    const out = new Map();
    for (const runs of groups.values())
        [...runs].sort((a, b) => -byDate(a, b)).forEach((b, i) => out.set(b.id, { n: i + 1, of: runs.length }));
    return out;
}
export const byDate = (a, b) => Date.parse(b.date) - Date.parse(a.date);
