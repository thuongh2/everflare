import { photo } from '../../lib/loginPhoto.js';

/** The number in the address changes with the photo, so browsers may keep it for good. */
export default (request, response, next) => {
  // eslint-disable-line no-unused-vars
  response.set('Cache-Control', 'public, max-age=31536000, immutable').status(200).type('image/webp').send(photo);
};
