const express = require('express');
const { helper } = require('./helper.js');

const app = express();
app.get('/', (req, res) => res.json({ message: helper() }));
app.listen(3000);
