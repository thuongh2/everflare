import { processEinvoices } from '../services/einvoice.js';

let running = false;
export default async function einvoice() {
  if (running) return;
  running = true;
  try {
    await processEinvoices();
  } finally {
    running = false;
  }
}
