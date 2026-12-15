// Loads every Mongoose model file so setup and seed see the full set.
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

function loadModels(dir = path.join(__dirname, '..', 'modules')) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) loadModels(p);
    else if (entry.name.endsWith('.model.js')) require(p);
  }
  return mongoose.models;
}
module.exports = { loadModels };
