/** A session id that was known before the sign-in must not be worth anything after it. */
export default (request, response, next) => {
  if (request.session) request.session.regenerate(next);
  else next();
};
