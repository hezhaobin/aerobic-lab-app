let db;

export function openDB() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('aerobic-lab', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('data');
    r.onsuccess = () => { db = r.result; ok(db); };
    r.onerror = () => no(r.error);
  });
}

export function loadState() {
  return new Promise((ok, no) => {
    const r = db.transaction('data').objectStore('data').get('state');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}

export function saveState(state) {
  return new Promise((ok, no) => {
    const t = db.transaction('data', 'readwrite');
    t.objectStore('data').put(state, 'state');
    t.oncomplete = ok;
    t.onerror = () => no(t.error);
  });
}
