import bodyParser from 'body-parser';

export default (request, response, next) => {
  bodyParser.json({ inflate: false })(request, response, err => {
    if (err) {
      response
        .status(400)
        .json({ error: { status: 400, code: 'INVALID_JSON', message: 'The request body is not valid JSON' } });
      return;
    }
    request.body ??= {};
    next();
  });
};
