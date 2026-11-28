import { fill } from "./i18n.js";
import { allBakes, deleteBake, persist, putBake, putBakes } from "./journal-db.js";
import { MEASURES, byDate, exportFile, exportName, mergeBakes, newBake, parseImport, parseNumber, predictedFor, recipeId, recipeOf, runNumbers, } from "./journal.js";
const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls)
        n.className = cls;
    if (text !== undefined)
        n.textContent = text;
    return n;
};
const button = (cls, text, onClick) => {
    const b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
};
const GROUPS = ["dough", "lamination", "yield", "bake"];
const groupKey = (g) => `group${g[0].toUpperCase()}${g.slice(1)}`;
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const toLocalInput = (iso) => {
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export function journal(host) {
    const dialog = el("dialog", "journal");
    document.body.appendChild(dialog);
    dialog.addEventListener("click", (e) => {
        if (e.target === dialog)
            dialog.close();
    });
    let bakes = [];
    let openId = null;
    let status = "";
    let broken = false;
    let filter = null;
    let runs = new Map();
    const t = () => host.strings().journal;
    const locale = () => (host.lang() === "it" ? "it-IT" : "en-GB");
    async function reload() {
        try {
            bakes = (await allBakes()).sort(byDate);
            broken = false;
        }
        catch {
            bakes = [];
            broken = true;
        }
    }
    async function save(b) {
        b.updatedAt = new Date().toISOString();
        try {
            await putBake(b);
        }
        catch {
            broken = true;
            draw();
        }
    }
    function summary(b) {
        const s = t();
        const head = el("div", "jsum");
        const when = new Date(b.date).toLocaleString(locale(), { dateStyle: "medium", timeStyle: "short" });
        const top = el("div", "jsumtop");
        const title = el("span", "jtitle");
        title.appendChild(el("strong", undefined, when));
        const id = recipeOf(b);
        const run = runs.get(b.id);
        const chip = el("span", `jchip${filter === id ? " on" : ""}`, fill(s.recipe, { id }) + (run && run.of > 1 ? ` · ${fill(s.runOf, run)}` : ""));
        chip.title = s.chipHint;
        chip.addEventListener("click", (e) => {
            e.stopPropagation();
            filter = filter === id ? null : id;
            draw();
        });
        title.appendChild(chip);
        top.append(title, el("span", "jstars", b.rating ? "★".repeat(b.rating) + "☆".repeat(5 - b.rating) : ""));
        head.appendChild(top);
        head.appendChild(el("span", "muted", fill(s.plan, {
            folds: b.params.turns.map((x) => x.fold).join("+"),
            butter: Math.round(b.params.butterMass),
            dough: Math.round(b.params.doughMass),
        })));
        let line = fill(s.expected, { cro: b.predicted.croissants, pac: b.predicted.pac });
        const m = b.measured;
        if (m.croissants !== null || m.pac !== null)
            line += ` · ${fill(s.made, { cro: m.croissants ?? "–", pac: m.pac ?? "–" })}`;
        head.appendChild(el("span", "muted", line));
        return head;
    }
    function helperText(b, key, unit) {
        const s = t();
        const hint = s[`h.${key}`] ?? "";
        const p = predictedFor(key, b);
        if (p === null)
            return hint;
        const shown = `${round(p)}${unit ? " " + unit : ""}`;
        const v = b.measured[key];
        let text = fill(s.predicted, { v: shown });
        if (v !== null) {
            const d = v - p;
            const pct = p ? ` (${d >= 0 ? "+" : ""}${round((d / p) * 100)}%)` : "";
            text = fill(s.deviation, { v: shown, d: `${d >= 0 ? "+" : ""}${round(d)}${pct}` });
        }
        return hint ? `${text} · ${hint}` : text;
    }
    function editor(b, sumNode) {
        const s = t();
        const body = el("div", "jbody");
        const refreshSummary = () => sumNode.replaceChildren(...summary(b).childNodes);
        const dateField = el("label", "jfield jwide");
        dateField.appendChild(el("span", "jlabel", s.date));
        const dateBox = el("div", "box");
        const date = el("input", "num");
        date.type = "datetime-local";
        date.value = toLocalInput(b.date);
        date.addEventListener("change", () => {
            const d = new Date(date.value);
            if (Number.isNaN(d.getTime()))
                return;
            b.date = d.toISOString();
            void save(b);
            refreshSummary();
        });
        dateBox.appendChild(date);
        dateField.appendChild(dateBox);
        body.appendChild(dateField);
        const numField = (label, unit, decimal, value, helperOf, set) => {
            const field = el("label", "jfield");
            field.appendChild(el("span", "jlabel", label));
            const box = el("div", "box");
            const input = el("input", "num");
            input.type = "text";
            input.inputMode = decimal ? "decimal" : "numeric";
            input.autocomplete = "off";
            input.value = value === null ? "" : String(value);
            box.appendChild(input);
            if (unit)
                box.appendChild(el("span", "unit", unit));
            const helper = el("p", "helper", helperOf());
            input.addEventListener("input", () => {
                const v = parseNumber(input.value);
                const bad = input.value.trim() !== "" && v === null;
                field.classList.toggle("error", bad);
                if (bad)
                    return;
                set(v);
                helper.textContent = helperOf();
                void save(b);
                refreshSummary();
            });
            field.append(box, helper);
            return field;
        };
        for (const g of GROUPS) {
            body.appendChild(el("h3", "jgroup", s[groupKey(g)]));
            const grid = el("div", "jgrid");
            for (const m of MEASURES.filter((x) => x.group === g)) {
                grid.appendChild(numField(s[`m.${m.key}`], m.unit, m.step < 1, b.measured[m.key], () => helperText(b, m.key, m.unit), (v) => {
                    b.measured[m.key] = v;
                }));
                if (m.key === "roomTemp")
                    b.foldTemps.forEach((v, i) => {
                        const turn = b.params.turns[i];
                        const label = turn ? fill(s.foldTemp, { n: i + 1, fold: turn.fold }) : s.finalTemp;
                        grid.appendChild(numField(label, "°C", true, v, () => s.foldTempHint, (x) => {
                            b.foldTemps[i] = x;
                        }));
                    });
            }
            body.appendChild(grid);
        }
        body.appendChild(el("h3", "jgroup", s.rating));
        const stars = el("div", "jrating");
        const paintStars = () => stars.querySelectorAll("button").forEach((btn, i) => btn.classList.toggle("on", b.rating !== null && i < b.rating));
        for (let i = 1; i <= 5; i++)
            stars.appendChild(button("jstar", "★", () => {
                b.rating = b.rating === i ? null : i;
                paintStars();
                void save(b);
                refreshSummary();
            }));
        paintStars();
        body.appendChild(stars);
        body.appendChild(el("h3", "jgroup", s.notes));
        const notes = el("textarea", "jnotes");
        notes.rows = 4;
        notes.placeholder = s.notesHint;
        notes.value = b.notes;
        notes.addEventListener("input", () => {
            b.notes = notes.value;
            void save(b);
        });
        body.appendChild(notes);
        const actions = el("div", "jactions");
        actions.append(button("applyfix", s.load, () => {
            host.restore(structuredClone(b.inputs));
            dialog.close();
        }), button("applyfix jdanger", s.delete, async () => {
            if (!confirm(s.deleteConfirm))
                return;
            try {
                await deleteBake(b.id);
            }
            catch {
                broken = true;
            }
            openId = null;
            await reload();
            draw();
        }));
        body.appendChild(actions);
        return body;
    }
    function draw() {
        const s = t();
        dialog.replaceChildren();
        const head = el("div", "jhead");
        head.append(el("h2", undefined, s.title), button("iconbtn", "×", () => dialog.close()));
        head.lastChild.title = s.close;
        dialog.appendChild(head);
        const bar = el("div", "jbar");
        const log = button("resetbtn", `+ ${s.log}`, async () => {
            const { inputs, params, plan } = host.snapshot();
            const b = newBake(inputs, params, plan);
            try {
                await putBake(b);
                status = s.logged;
            }
            catch {
                broken = true;
            }
            openId = b.id;
            await reload();
            draw();
        });
        log.title = s.logHint;
        const exp = button("resetbtn", s.export, () => {
            const file = exportName();
            const blob = new Blob([JSON.stringify(exportFile(bakes), null, 2)], { type: "application/json" });
            const a = el("a");
            a.href = URL.createObjectURL(blob);
            a.download = file;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            status = fill(s.exported, { n: bakes.length, file });
            draw();
        });
        exp.disabled = !bakes.length;
        const picker = el("input");
        picker.type = "file";
        picker.accept = "application/json,.json";
        picker.hidden = true;
        picker.addEventListener("change", async () => {
            const f = picker.files?.[0];
            if (!f)
                return;
            const res = parseImport(await f.text());
            if (!res.ok) {
                status = s[res.error === "json" ? "importJson" : res.error === "version" ? "importVersion" : "importFormat"];
            }
            else {
                const m = mergeBakes(bakes, res.bakes);
                try {
                    await putBakes(m.write);
                }
                catch {
                    broken = true;
                }
                status = fill(s.imported, { added: m.added, updated: m.updated, unchanged: m.unchanged }) + (res.skipped ? " " + fill(s.importSkipped, { n: res.skipped }) : "");
                await reload();
            }
            draw();
        });
        const imp = button("resetbtn", s.import, () => picker.click());
        bar.append(log, exp, imp, picker);
        dialog.appendChild(bar);
        if (status)
            dialog.appendChild(el("p", "jstatus", status));
        const { inputs, params } = host.snapshot();
        const current = recipeId(params, inputs.liquids);
        const before = bakes.filter((b) => recipeOf(b) === current).length;
        const cur = el("p", "jcurrent");
        cur.textContent = before
            ? fill(before === 1 ? s.currentOnce : s.currentSame, { id: current, n: before })
            : fill(s.currentNew, { id: current });
        if (before && filter !== current)
            cur.appendChild(button("linkbtn", fill(s.filterOn, { id: current }), () => {
                filter = current;
                draw();
            }));
        dialog.appendChild(cur);
        dialog.appendChild(el("p", "secnote", broken ? s.noStorage : s.storeNote));
        if (!bakes.length)
            dialog.appendChild(el("p", "muted", s.empty));
        runs = runNumbers(bakes);
        const shown = filter ? bakes.filter((b) => recipeOf(b) === filter) : bakes;
        if (filter) {
            const f = el("p", "jcurrent", fill(s.filtered, { id: filter, n: shown.length }));
            f.appendChild(button("linkbtn", s.showAll, () => {
                filter = null;
                draw();
            }));
            dialog.appendChild(f);
        }
        const list = el("div", "jlist");
        for (const b of shown) {
            const card = el("div", `jcard${b.id === openId ? " open" : ""}`);
            const sum = summary(b);
            const toggle = el("button", "jtoggle");
            toggle.type = "button";
            toggle.appendChild(sum);
            toggle.addEventListener("click", () => {
                openId = openId === b.id ? null : b.id;
                status = "";
                draw();
            });
            card.appendChild(toggle);
            if (b.id === openId)
                card.appendChild(editor(b, sum));
            list.appendChild(card);
        }
        dialog.appendChild(list);
    }
    return {
        async open() {
            status = "";
            void persist();
            await reload();
            draw();
            if (!dialog.open)
                dialog.showModal();
        },
        refresh() {
            if (dialog.open)
                draw();
        },
    };
}
