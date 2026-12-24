import { tick } from '../services/flow/engine.js';

let running = false;
export default async function workflow() {
  if (running) return;
  running = true;
  try {
    await tick();
  } finally {
    running = false;
  }
}
