const fs = require('fs');
const path = require('path');
const he = require('he');
const { createEntityTolerantPatternString, escapeRegExp } = require('../utils/textHelper');
const keywordsData = require('../config/keywords');

const contentJsonPath = path.join(__dirname, '../../keywords/keywords-content.json');
const addressJsonPath = path.join(__dirname, '../../keywords/keywords-address.json');

function getFileMtime(filePath) {
    try {
        return fs.statSync(filePath).mtimeMs;
    } catch (e) {
        return 0;
    }
}

function compileRuleSet(replaceRules, ignoreRules) {
    const compiledRules = replaceRules.map(rule => ({
        tuKhoa: rule.tuKhoa,
        regex: new RegExp(createEntityTolerantPatternString(rule.tuKhoa), 'gi')
    })).sort((a, b) => b.tuKhoa.length - a.tuKhoa.length);

    const compiledIgnoreRules = [];
    if (Array.isArray(ignoreRules)) {
        const seen = new Set();
        for (const rule of ignoreRules) {
            if (!rule) continue;
            const rawLower = String(rule).trim().toLowerCase().replace(/\s+/g, ' ');
            if (rawLower && !seen.has(rawLower)) {
                seen.add(rawLower);
                compiledIgnoreRules.push(rawLower);
            }
            const encLower = he.encode(String(rule).trim(), { decimal: true }).toLowerCase();
            if (encLower && !seen.has(encLower)) {
                seen.add(encLower);
                compiledIgnoreRules.push(encLower);
            }
        }
    }

    let plainMegaRegex = null;
    if (replaceRules.length > 0) {
        const plainKeywordsPattern = replaceRules
            .map(r => escapeRegExp(r.tuKhoa.trim()).replace(/\s+/g, '\\s+'))
            .sort((a, b) => b.length - a.length)
            .join('|');
        plainMegaRegex = new RegExp(`(?<=^|[\\s.,!?;:"'\\(\\[\\{>\\-])(?:${plainKeywordsPattern})(?=[\\s.,!?;:"'\\)\\]\\}<\\-]|$)`, 'gi');
    } else {
        plainMegaRegex = new RegExp(`(?!)`, 'gi'); // match nothing
    }

    return { replaceRules, ignoreRules, compiledRules, compiledIgnoreRules, plainMegaRegex };
}

function buildRuleSetFromContentJson() {
    console.log("Loading JSON content rules...");
    const replaceRules = [];
    const ignoreRules = keywordsData.whitelist || [];

    const groups = ['group1', 'group2a', 'group2b'];
    for (const group of groups) {
        if (keywordsData[group] && Array.isArray(keywordsData[group])) {
            for (const kw of keywordsData[group]) {
                const tuKhoaStr = String(kw).trim();
                if (tuKhoaStr) {
                    replaceRules.push({
                        tuKhoa: tuKhoaStr,
                        thayThe: '',
                        tuKhoaEncoded: he.encode(tuKhoaStr, { decimal: true }),
                        thayTheEncoded: ''
                    });
                }
            }
        }
    }

    console.log(`[JSON Content] Đã nạp ${replaceRules.length} luật thay thế hợp lệ và ${ignoreRules.length} luật BỎ QUA.`);
    return compileRuleSet(replaceRules, ignoreRules);
}

function buildRuleSetFromJson() {
    console.log("Loading JSON replace rules...");
    let locations = [];
    let ignoreRules = [];
    try {
        const keywords2 = JSON.parse(fs.readFileSync(addressJsonPath, 'utf8'));
        if (keywords2.locations) {
            locations = keywords2.locations;
        } else if (Array.isArray(keywords2)) {
            locations = keywords2;
        }
        if (Array.isArray(keywords2.whitelist)) {
            ignoreRules = keywords2.whitelist;
        }
    } catch (e) {
        console.error("Error reading keywords-address.json", e);
    }
    const replaceRules = [];
    let entries = [];
    if (Array.isArray(locations)) {
        entries = locations;
    } else if (typeof locations === 'object' && locations !== null) {
        entries = Object.keys(locations).map(k => ({ tuKhoa: k, thayThe: locations[k] }));
    }

    for (const loc of entries) {
        if (!loc) continue;
        const tuKhoaStr = typeof loc === 'object' ? String(loc.tuKhoa).trim() : String(loc).trim();
        const thayTheStr = typeof loc === 'object' ? String(loc.thayThe).trim() : '';
        if (!tuKhoaStr) continue;
        replaceRules.push({
            tuKhoa: tuKhoaStr,
            thayThe: thayTheStr,
            tuKhoaEncoded: he.encode(tuKhoaStr, { decimal: true }),
            thayTheEncoded: thayTheStr ? he.encode(thayTheStr, { decimal: true }) : ''
        });
    }
    console.log(`[JSON] Đã nạp ${replaceRules.length} luật địa điểm và ${ignoreRules.length} luật BỎ QUA.`);
    return compileRuleSet(replaceRules, ignoreRules);
}

let ruleSet1 = buildRuleSetFromContentJson();
let contentMtime = getFileMtime(contentJsonPath);

let ruleSet2 = buildRuleSetFromJson();
ruleSet2.isLocationSet = true;
let addressMtime = getFileMtime(addressJsonPath);

function reloadRules() {
    const rawData = fs.readFileSync(contentJsonPath, 'utf8');
    const newData = JSON.parse(rawData);

    for (let key in keywordsData) delete keywordsData[key];
    Object.assign(keywordsData, newData);

    ruleSet1 = buildRuleSetFromContentJson();
    contentMtime = getFileMtime(contentJsonPath);
}

function reloadAddressRules() {
    ruleSet2 = buildRuleSetFromJson();
    ruleSet2.isLocationSet = true;
    addressMtime = getFileMtime(addressJsonPath);
}

function getActiveRuleSet(req) {
    const set = req.query.keywordSet || '1';
    if (set === '2') {
        const currentMtime = getFileMtime(addressJsonPath);
        if (currentMtime && currentMtime !== addressMtime) {
            try { reloadAddressRules(); } catch (e) { console.error('Auto-reload keywords-address.json failed:', e.message); }
        }
        return ruleSet2;
    } else {
        const currentMtime = getFileMtime(contentJsonPath);
        if (currentMtime && currentMtime !== contentMtime) {
            try { reloadRules(); } catch (e) { console.error('Auto-reload keywords-content.json failed:', e.message); }
        }
        return ruleSet1;
    }
}

module.exports = {
    getActiveRuleSet,
    reloadRules,
    reloadAddressRules,
    get ruleSet1() { return ruleSet1; },
    get ruleSet2() { return ruleSet2; }
};
