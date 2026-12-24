import '@testing-library/jest-dom/vitest'

// Node 25 has its own localStorage, which hides jsdom's and does nothing without a file.
if (typeof localStorage?.clear !== 'function') {
  const { jsdom } = globalThis as unknown as { jsdom: { window: Window } }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: jsdom.window.localStorage })
}
