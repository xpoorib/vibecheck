import express from 'express';
import _ from 'lodash';

const app = express();

app.get('/', (request, response) => {
  response.json({ data: _.chunk([1, 2, 3, 4], 2), path: request.path });
});

app.listen(3000);
