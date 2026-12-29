import { demoState } from './demo-data.js';
import { localISO } from './core.js';

const KEY = 'crew-timesheets:v1';
let memory = null;

// localStorage can be blocked (private windows, strict settings). The demo then keeps working in memory.
export function load() {
  if (memory) return memory;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved?.users && saved?.projects && saved?.sheets) memory = saved;
  } catch { /* unreadable data: start from the demo set */ }
  return memory ?? reset();
}
export function save(state) {
  memory = state;
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { return false; }
}
export function reset() {
  save(demoState(localISO()));
  return memory;
}
export const newId = (prefix) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
