'use strict';
// Fixture loader; also gives core.js the DOMParser it finds globally in Lampa.
var fs = require('node:fs');
var path = require('node:path');
var JSDOM = require('jsdom').JSDOM;

if (typeof global.DOMParser === 'undefined') global.DOMParser = new JSDOM('').window.DOMParser;

function fixture(name) {
  return fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', name), 'utf8');
}

module.exports = fixture;
