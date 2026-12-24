// Before any store code: what it expects to find on a machine.
import { env } from 'cloudflare:workers';
for (const [k, v] of Object.entries(env)) if (typeof v === 'string') process.env[k] ??= v;
process.env.NODE_ENV = 'production';
