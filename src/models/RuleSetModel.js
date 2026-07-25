const fs = require('fs');
const path = require('path');
const xlsx = require('xlsx');
const he = require('he');
const { createEntityTolerantPatternString, escapeRegExp } = require('../utils/textHelper');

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

function buildRuleSetFromExcel() {
    console.log("Loading Excel replace rules...");
    const excelWorkbook = xlsx.readFile(path.join(__dirname, '../../keywords/Lọc từ khóa _Nhất, Hàng Đầu_.xlsx'));
    const excelSheet = excelWorkbook.Sheets['Thống kê từ khóa'];
    const excelData = xlsx.utils.sheet_to_json(excelSheet, { header: 1 });
    const replaceRules = [];
    const ignoreRules = [];
    for (let i = 1; i < excelData.length; i++) {
        const row = excelData[i];
        if (!row || row.length < 5) continue;
        const tuKhoa = row[1];
        const thayThe = row[4] ? String(row[4]) : '';
        if (tuKhoa && thayThe) {
            const tuKhoaStr = String(tuKhoa).trim();
            if (thayThe.trim().toUpperCase() !== 'BỎ QUA') {
                replaceRules.push({
                    tuKhoa: tuKhoaStr,
                    thayThe: thayThe.trim(),
                    tuKhoaEncoded: he.encode(tuKhoaStr, { decimal: true }),
                    thayTheEncoded: he.encode(thayThe.trim(), { decimal: true })
                });
            } else {
                ignoreRules.push(tuKhoaStr);
            }
        }
    }
    console.log(`[Excel] Đã nạp ${replaceRules.length} luật thay thế hợp lệ và ${ignoreRules.length} luật BỎ QUA.`);
    return compileRuleSet(replaceRules, ignoreRules);
}

function buildRuleSetFromJson() {
    console.log("Loading JSON replace rules...");
    let locations = [];
    try {
        const keywords2 = JSON.parse(fs.readFileSync(path.join(__dirname, '../../keywords/keywords2.json'), 'utf8'));
        if (keywords2.locations) {
            locations = keywords2.locations;
        } else if (Array.isArray(keywords2)) {
            locations = keywords2;
        }
    } catch (e) {
        console.error("Error reading keywords2.json", e);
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

const ruleSet1 = buildRuleSetFromExcel();
const ruleSet2 = buildRuleSetFromJson();
ruleSet2.isLocationSet = true;

function getActiveRuleSet(req) {
    const set = req.query.keywordSet || '1';
    return set === '2' ? ruleSet2 : ruleSet1;
}

module.exports = {
    getActiveRuleSet,
    ruleSet1,
    ruleSet2
};
