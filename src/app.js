const express = require('express');
const path = require('path');
const expressLayouts = require('express-ejs-layouts');
const routes = require('./routes');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(expressLayouts);
app.set('layout', 'layout'); // sẽ dùng layout.ejs mặc định

// Middleware to expose current path to all views (used by sidebar)
app.use((req, res, next) => {
    res.locals.path = req.path;
    next();
});

app.use('/', routes);

module.exports = app;
