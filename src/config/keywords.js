const fs = require('fs');
const path = require('path');

const keywordsDataPath = path.join(__dirname, '../../keywords/keywords-content.json');
let keywordsData = {};

try {
    keywordsData = JSON.parse(fs.readFileSync(keywordsDataPath, 'utf8'));
} catch (e) {
    console.error("Error reading keywords-content.json", e);
}

module.exports = keywordsData;
