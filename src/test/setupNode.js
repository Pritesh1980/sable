import 'fake-indexeddb/auto'

// Provide the same in-memory localStorage mock as src/test/setup.js for pure-Node unit tests.
const _store = {}
const localStorageMock = {
  getItem: (key) => _store[key] ?? null,
  setItem: (key, value) => { _store[key] = String(value) },
  removeItem: (key) => { delete _store[key] },
  clear: () => { Object.keys(_store).forEach((k) => delete _store[k]) },
  get length() { return Object.keys(_store).length },
  key: (i) => Object.keys(_store)[i] ?? null,
}
Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock, writable: true })
