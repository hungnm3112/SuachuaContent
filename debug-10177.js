const mysql = require('mysql2/promise');
const heLib = require('he');
const xlsx = require('xlsx');

function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildMap(html) {
    let plainText = '';
    let map = [];
    let inTag = false;
    
    let i = 0;
    while (i < html.length) {
        if (html[i] === '<') {
            inTag = true;
            let tagStart = i;
            while (i < html.length && html[i] !== '>') {
                i++;
            }
            plainText += ' ';
            map.push(tagStart);
            i++;
        } else if (html[i] === '&') {
            let end = i;
            while (end < html.length && html[end] !== ';' && end - i < 10) {
                end++;
            }
            if (html[end] === ';') {
                const entity = html.substring(i, end + 1);
                const decoded = heLib.decode(entity);
                for (let j = 0; j < decoded.length; j++) {
                    plainText += decoded[j];
                    map.push(i);
                }
                i = end + 1;
            } else {
                plainText += html[i];
                map.push(i);
                i++;
            }
        } else {
            plainText += html[i];
            map.push(i);
            i++;
        }
    }
    
    let collapsedText = '';
    let collapsedMap = [];
    let lastWasSpace = false;
    for (let k = 0; k < plainText.length; k++) {
        const char = plainText[k];
        const isSpace = /\s/.test(char) || char === ' ' || char === '\n';
        if (isSpace) {
            if (!lastWasSpace) {
                collapsedText += ' ';
                collapsedMap.push(map[k]);
                lastWasSpace = true;
            }
        } else {
            collapsedText += char;
            collapsedMap.push(map[k]);
            lastWasSpace = false;
        }
    }
    
    return { plainText: collapsedText, map: collapsedMap };
}

function replaceAllInHTML(html, plainMegaRegex, rulesMap) {
    if (!html) return html;
    const { plainText, map } = buildMap(html);
    
    let matches = [];
    plainMegaRegex.lastIndex = 0;
    let match;
    while ((match = plainMegaRegex.exec(plainText)) !== null) {
        matches.push({
            start: match.index,
            end: match.index + match[0].length,
            text: match[0]
        });
    }
    
    if (matches.length === 0) return { html, matched: false };
    
    matches.sort((a, b) => b.start - a.start);
    
    let newHtml = html;
    for (const m of matches) {
        let htmlStart = map[m.start];
        let htmlEnd = m.end < map.length ? map[m.end] : html.length; 
        
        const matchedHtml = newHtml.substring(htmlStart, htmlEnd);
        const tags = matchedHtml.match(/<[^>]+>/g) || [];
        const tagsStr = tags.join('');
        
        const key = m.text.trim().toLowerCase().replace(/\s+/g, ' ');
        const replacement = rulesMap[key] !== undefined ? rulesMap[key] : rulesMap[m.text.trim().toLowerCase()];
        if (replacement === undefined) continue;
        
        const replacedHtml = replacement + tagsStr;
        newHtml = newHtml.substring(0, htmlStart) + replacedHtml + newHtml.substring(htmlEnd);
    }
    
    return { html: newHtml, matched: true, matches: matches };
}

async function run() {
    const workbook = xlsx.readFile('Lọc từ khóa _Nhất, Hàng Đầu_.xlsx');
    const sheet = workbook.Sheets['Thống kê từ khóa'];
    const data = xlsx.utils.sheet_to_json(sheet, { header: 1 });
    
    const replaceRules = [];
    for (let i = 1; i < data.length; i++) {
        const row = data[i];
        if (!row || row.length < 5) continue;
        const tuKhoa = row[1];
        const thayThe = row[4] ? String(row[4]) : '';
        if (tuKhoa && thayThe && thayThe.trim().toUpperCase() !== 'BỎ QUA') {
            replaceRules.push({
                tuKhoa: String(tuKhoa).trim(),
                thayThe: thayThe.trim()
            });
        }
    }
    
    const plainKeywordsPattern = replaceRules
        .map(r => escapeRegExp(r.tuKhoa))
        .sort((a, b) => b.length - a.length)
        .join('|');
    const plainMegaRegex = new RegExp(`(?<=^|[\\s.,!?;:"'\\(\\[\\{>\\-])(?:${plainKeywordsPattern})(?=[\\s.,!?;:"'\\)\\]\\}<\\-]|$)`, 'gi');
    
    const rulesMap = {};
    for (const r of replaceRules) {
        const key = r.tuKhoa.trim().toLowerCase().replace(/\s+/g, ' ');
        rulesMap[key] = r.thayThe;
    }

    const connection = await mysql.createConnection({host: '127.0.0.1', port: 3310, user: 'root', password: '', database: 'suachua_thang'});
    const [rows] = await connection.query('SELECT content FROM fs_news WHERE id = 10177');
    const content = rows[0].content;
    
    console.log("Analyzing 10177...");
    const res = replaceAllInHTML(content, plainMegaRegex, rulesMap);
    console.log("Matched?", res.matched);
    if (res.matched) {
        console.log(res.matches); const hStart = res.html.indexOf('tạp.'); console.log(res.html.substring(hStart - 10, hStart + 350));
    }
    
    await connection.end();
}
run();
