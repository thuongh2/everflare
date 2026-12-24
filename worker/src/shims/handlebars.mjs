import runtime from 'handlebars/runtime';
import { createHash } from 'node:crypto';
import { specs } from '../../.gen/mails.mjs';
export default Object.assign(runtime, {
  compile(text) {
    const spec = specs[createHash('sha1').update(text).digest('hex')];
    if (!spec) throw new Error('This email template was not in the build. Build the Worker again.');
    return runtime.template(spec);
  }
});
