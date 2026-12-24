import { rateLimit } from 'express-rate-limit';

/**
 * EverShop limits its sign-in forms to 8 tries in 15 minutes, but not the two addresses that give a token for the same
 * password. Same limit here. On Cloudflare the package is replaced by one that counts for all instances together.
 */
export const tryLimit = rateLimit({
  windowMs: 15 * 60e3,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (request, response) => {
    response
      .set('Retry-After', '900')
      .status(429)
      .json({ error: { status: 429, message: 'Too many requests. Please slow down and try again later.' } });
  }
});
