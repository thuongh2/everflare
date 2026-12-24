import Ajv from './ajv.mjs';
export function getAjv({ useDefaults = 'empty' } = {}) {
  const a = new Ajv({ strict: false, useDefaults, allErrors: true });
  a.addFormat('digit', /^[0-9]*$/);
  return a;
}
