/** These pages moved into Settings. Old links and bookmarks still arrive. */
export default (request, response) => {
  const page = request.params.page;
  response.redirect(302, `/admin/setting/${page === 'settings' ? 'subscriptions' : page}`);
};
