// In-memory MMKV replacement for unit tests.
const createMMKV = () => {
  const map = new Map();
  return {
    getString: (k) => (map.has(k) ? String(map.get(k)) : undefined),
    getNumber: (k) => (map.has(k) ? Number(map.get(k)) : undefined),
    getBoolean: (k) => (map.has(k) ? Boolean(map.get(k)) : undefined),
    set: (k, v) => map.set(k, v),
    remove: (k) => map.delete(k),
    delete: (k) => map.delete(k),
    contains: (k) => map.has(k),
    getAllKeys: () => Array.from(map.keys()),
    clearAll: () => map.clear(),
  };
};
module.exports = { createMMKV };
