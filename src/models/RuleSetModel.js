const fs = require('fs');
const path = require('path');
const he = require('he');
const { createEntityTolerantPatternString, escapeRegExp } = require('../utils/textHelper');
const keywordsData = require('../config/keywords');

function compileRuleSet(replaceRules, ignoreRules) {
    const compiledRules = replaceRules.map(rule => ({
        tuKhoa: rule.tuKhoa,
        regex: new RegExp(createEntityTolerantPatternString(rule.tuKhoa), 'gi')
    })).sort((a, b) => b.tuKhoa.length - a.tuKhoa.length);

    let plainMegaRegex = null;
    if (replaceRules.length > 0) {
        const plainKeywordsPattern = replaceRules
            .map(r => escapeRegExp(r.tuKhoa))
            .sort((a, b) => b.length - a.length)
            .join('|');
        plainMegaRegex = new RegExp(`(?<=^|[\\s.,!?;:"'\\(\\[\\{>\\-])(?:${plainKeywordsPattern})(?=[\\s.,!?;:"'\\)\\]\\}<\\-]|$)`, 'gi');
    } else {
        plainMegaRegex = new RegExp(`(?!)`, 'gi'); // match nothing
    }

    return { replaceRules, ignoreRules, compiledRules, plainMegaRegex };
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
    try {
        const keywords2 = JSON.parse(fs.readFileSync(path.join(__dirname, '../../keywords/keywords-address.json'), 'utf8'));
        if (keywords2.locations) {
            locations = keywords2.locations;
        } else if (Array.isArray(keywords2)) {
            locations = keywords2;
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
        replaceRules.push({
            tuKhoa: tuKhoaStr,
            thayThe: thayTheStr,
            tuKhoaEncoded: he.encode(tuKhoaStr, { decimal: true }),
            thayTheEncoded: thayTheStr ? he.encode(thayTheStr, { decimal: true }) : ''
        });
    }
    console.log(`[JSON] Đã nạp ${replaceRules.length} luật địa điểm.`);
    return compileRuleSet(replaceRules, []);
}

let ruleSet1 = buildRuleSetFromContentJson();
const ruleSet2 = buildRuleSetFromJson();
ruleSet2.isLocationSet = true;

function reloadRules() {
    const rawData = fs.readFileSync(path.join(__dirname, '../../keywords/keywords-content.json'), 'utf8');
    const newData = JSON.parse(rawData);
    
    for (let key in keywordsData) delete keywordsData[key];
    Object.assign(keywordsData, newData);
    
    ruleSet1 = buildRuleSetFromContentJson();
}

function getActiveRuleSet(req) {
    const set = req.query.keywordSet || '1';
    return set === '2' ? ruleSet2 : ruleSet1;
}

module.exports = {
    getActiveRuleSet,
    reloadRules,
    ruleSet1,
    ruleSet2
};
