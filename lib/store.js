'use strict';
// ADICĂ! v1 – stocare simplă pe disc (JSON atomic) în folderul date-salvate/.
const fs = require('fs');
const path = require('path');

function loadJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { return JSON.parse(JSON.stringify(fallback)); }
}
function saveJson(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.rapoarte = loadJson(path.join(dir, 'rapoarte.json'), []);
    this.service = loadJson(path.join(dir, 'service.json'), []);
    this.feedback = loadJson(path.join(dir, 'feedback.json'), []);
    this.statistici = loadJson(path.join(dir, 'statistici.json'), {
      jocuri: [], cartonase: {}, totalRunde: 0, totalGhicite: 0,
      moduri: { 'MIMEAZĂ': 0, 'DESENEAZĂ': 0, 'EXPLICĂ': 0, 'FREDONEAZĂ': 0 }
    });
    this._dirty = new Set();
  }
  save(name) {
    this._dirty.add(name);
    if (!this._t) this._t = setTimeout(() => this.flush(), 250);
  }
  flush() {
    if (this._t) { clearTimeout(this._t); this._t = null; }
    for (const name of this._dirty) {
      const map = { 'rapoarte.json': this.rapoarte, 'service.json': this.service, 'feedback.json': this.feedback, 'statistici.json': this.statistici };
      if (map[name] !== undefined) saveJson(path.join(this.dir, name), map[name]);
    }
    this._dirty.clear();
  }
}

module.exports = Store;
