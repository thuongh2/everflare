import { processNotifications } from '../services/notify/index.js';

let running = false;
export default async function notify() {
  if (running) return;
  running = true;
  try {
    await processNotifications();
  } finally {
    running = false;
  }
}
