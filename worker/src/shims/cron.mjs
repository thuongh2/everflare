import { Cron } from 'croner';
const validate = s => {
  try {
    new Cron(s, { paused: true });
    return true;
  } catch {
    return false;
  }
};
export { validate };
export default {
  validate,
  schedule() {
    throw new Error('Jobs are started by the Cron Trigger');
  }
};
