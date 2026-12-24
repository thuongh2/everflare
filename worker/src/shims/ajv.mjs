// Ajv writes a function for each schema, which Workers forbid. @cfworker/json-schema reads the schema instead.
// Added here: defaults written into the data and the `errorMessage` texts, as EverShop uses them.
import { Validator, format } from '@cfworker/json-schema';
const point = (o, p) =>
  p
    .replace(/^#\/?/, '')
    .split('/')
    .filter(Boolean)
    .reduce((v, k) => v?.[decodeURIComponent(k).replace(/~1/g, '/').replace(/~0/g, '~')], o);
const isObject = v => v && typeof v === 'object' && !Array.isArray(v);
function fill(schema, data, mode) {
  if (!isObject(schema)) return;
  if (isObject(schema.properties) && isObject(data))
    for (const [k, s] of Object.entries(schema.properties)) {
      if (
        s?.default !== undefined &&
        (data[k] === undefined || (mode === 'empty' && (data[k] === null || data[k] === '')))
      )
        data[k] = structuredClone(s.default);
      fill(s, data[k], mode);
    }
  if (Array.isArray(data) && isObject(schema.items)) data.forEach(d => fill(schema.items, d, mode));
  for (const s of schema.allOf ?? []) fill(s, data, mode);
}
function message(schema, e) {
  const parts = e.keywordLocation.replace(/^#\/?/, '').split('/'),
    at = parts.slice(0, -1).join('/'),
    parent = point(schema, at),
    m = parent?.errorMessage;
  if (typeof m === 'string') return m;
  const word = m?.[e.keyword];
  if (typeof word === 'string') return word;
  if (e.keyword === 'required') {
    const field = /"([^"]+)"/.exec(e.error)?.[1];
    return word?.[field] ?? `must have required property '${field}'`;
  }
  if (e.keyword === 'type') {
    const up = point(schema, parts.slice(0, -3).join('/'))?.errorMessage,
      own = e.instanceLocation.split('/').pop();
    return up?.properties?.[own] ?? `must be ${[parent?.type].flat().join(',')}`;
  }
  const own = e.instanceLocation.split('/').pop(),
    up = point(schema, parts.slice(0, -3).join('/'))?.errorMessage;
  return up?.properties?.[own] ?? e.error;
}
const SUMMARY = new Set([
  'properties',
  'items',
  'additionalProperties',
  'patternProperties',
  '$ref',
  'allOf',
  'if',
  'then',
  'else',
  'dependentSchemas',
  'prefixItems'
]);
export class Ajv {
  errors = null;
  #cache = new WeakMap();
  #own = new Map();
  constructor(options = {}) {
    this.options = options;
  }
  addFormat(name, f) {
    format[name] =
      f instanceof RegExp ? v => f.test(v) : typeof f === 'function' ? f : v => new RegExp(f.validate ?? f).test(v);
    return this;
  }
  /** Own keywords, called for each value they stand beside. EverShop has one: skipEscape. */
  addKeyword(k) {
    if (k?.compile) this.#own.set(k.keyword, k.compile);
    return this;
  }
  addSchema() {
    return this;
  }
  validateSchema() {
    this.errors = null;
    return true;
  }
  errorsText(errors = this.errors) {
    return (errors ?? []).map(e => `data${e.instancePath} ${e.message}`).join(', ');
  }
  validate(schema, data) {
    const v = this.compile(schema),
      ok = v(data);
    this.errors = v.errors;
    return ok;
  }
  #visit(schema, data, root, at) {
    if (!isObject(schema)) return;
    for (const [word, make] of this.#own)
      if (word in schema) make(schema[word], schema)(data, { rootData: root, instancePath: at });
    if (isObject(data))
      for (const [k, s] of Object.entries(schema.properties ?? {}))
        if (data[k] !== undefined) this.#visit(s, data[k], root, `${at}/${k}`);
    if (Array.isArray(data)) data.forEach((d, i) => this.#visit(schema.items, d, root, `${at}/${i}`));
    for (const s of [...(schema.allOf ?? []), ...(schema.anyOf ?? []), ...(schema.oneOf ?? [])])
      this.#visit(s, data, root, at);
  }
  compile(schema) {
    const known = isObject(schema) && this.#cache.get(schema);
    if (known) return known;
    const { useDefaults, allErrors } = this.options,
      checker = new Validator(schema, '7', !allErrors);
    const check = data => {
      if (useDefaults) fill(schema, data, useDefaults);
      // Fields set to undefined are absent, as they are for Ajv.
      const { valid, errors } = checker.validate(JSON.parse(JSON.stringify(data ?? null)));
      check.errors = valid
        ? null
        : errors
            .filter(e => !SUMMARY.has(e.keyword))
            .map(e => ({
              keyword: e.keyword,
              instancePath: e.instanceLocation.replace(/^#/, ''),
              schemaPath: e.keywordLocation,
              message: message(schema, e),
              params: {}
            }));
      if (!valid && !check.errors.length)
        check.errors = [
          { keyword: errors[0].keyword, instancePath: '', schemaPath: '', message: errors[0].error, params: {} }
        ];
      if (valid && this.#own.size) this.#visit(schema, data, data, '');
      return valid;
    };
    check.errors = null;
    check.schema = schema;
    if (isObject(schema)) this.#cache.set(schema, check);
    return check;
  }
}
export default Ajv;
