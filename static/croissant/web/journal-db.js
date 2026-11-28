const DB = "croissant-calc";
const STORE = "bakes";
let opening = null;
function db() {
    opening ??= new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined")
            return reject(new Error("no IndexedDB"));
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
    opening.catch(() => (opening = null));
    return opening;
}
async function run(mode, work) {
    const tx = (await db()).transaction(STORE, mode);
    const req = work(tx.objectStore(STORE));
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve(req ? req.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
}
export const allBakes = async () => (await run("readonly", (s) => s.getAll())) ?? [];
export const putBake = (b) => run("readwrite", (s) => void s.put(b));
export const putBakes = (bs) => run("readwrite", (s) => bs.forEach((b) => s.put(b)));
export const deleteBake = (id) => run("readwrite", (s) => void s.delete(id));
export async function persist() {
    try {
        return (await navigator.storage?.persist?.()) ?? false;
    }
    catch {
        return false;
    }
}
