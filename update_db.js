const xlsx = require('xlsx');
const mysql = require('mysql2/promise');
const he = require('he');
const fs = require('fs');

async function main() {
    console.log("BẮT ĐẦU QUÁ TRÌNH UPDATE DATABASE...");
    console.log("Bước 1: Đọc logic từ file Excel...");
    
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
                thayThe: thayThe.trim(),
                tuKhoaEncoded: he.encode(String(tuKhoa).trim(), { decimal: true }),
                thayTheEncoded: he.encode(thayThe.trim(), { decimal: true })
            });
        }
    }
    
    console.log(`Đã nạp ${replaceRules.length} luật thay thế hợp lệ.`);

    console.log("Bước 2: Xử lý cơ sở dữ liệu...");
    const connection = await mysql.createConnection({
        host: '127.0.0.1',
        port: 3310,
        user: 'root',
        password: '',
        database: 'suachua_thang'
    });

    console.log("Đã kết nối CSDL, đang lấy toàn bộ dữ liệu...");
    const [rows] = await connection.execute('SELECT id, title, summary, content FROM fs_news ORDER BY id DESC');
    console.log(`Đã lấy ${rows.length} bài viết.`);

    const heLib = require('he');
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
            const isSpace = /\s/.test(char);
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
        plainText.replace(plainMegaRegex, (match, ...args) => {
            const offset = args[args.length - 2];
            matches.push({
                start: offset,
                end: offset + match.length,
                text: match
            });
            return match;
        });
        
        if (matches.length === 0) return html;
        
        matches.sort((a, b) => b.start - a.start);
        
        let newHtml = html;
        for (const m of matches) {
            let htmlStart = map[m.start];
            let htmlEnd = m.end < map.length ? map[m.end] : html.length; 
            
            const matchedHtml = newHtml.substring(htmlStart, htmlEnd);
            
            // Preserve tags and newlines
            let preservedHTML = '';
            let inTag = false;
            for (let i = 0; i < matchedHtml.length; i++) {
                if (matchedHtml[i] === '<') inTag = true;
                if (inTag) preservedHTML += matchedHtml[i];
                else if (matchedHtml[i] === '\n' || matchedHtml[i] === '\r') preservedHTML += matchedHtml[i];
                if (matchedHtml[i] === '>') inTag = false;
            }
            
            const key = m.text.trim().toLowerCase().replace(/\s+/g, ' ');
            let replacement = rulesMap[key];
            if (replacement === undefined) replacement = rulesMap[m.text.trim().toLowerCase()];
            if (replacement === undefined) continue; // safety fallback
            
            const replacedHtml = replacement + preservedHTML;
            newHtml = newHtml.substring(0, htmlStart) + replacedHtml + newHtml.substring(htmlEnd);
        }
        
        return newHtml;
    }

    console.log("Đang biên dịch Mega Regex...");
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

    let changedCount = 0;
    let processedCount = 0;
    const totalRows = rows.length;
    console.log("Đang tiến hành phân tích và update các bài viết...");

    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        let newTitle = row.title || '';
        let newSummary = row.summary || '';
        let newContent = row.content || '';
        let isChanged = false;

        const checkAndReplace = (sourceStr) => {
            let res = replaceAllInHTML(sourceStr, plainMegaRegex, rulesMap);
            return { res, changed: res !== sourceStr };
        };

        const tRes = checkAndReplace(newTitle);
        if (tRes.changed) { newTitle = tRes.res; isChanged = true; }

        const sRes = checkAndReplace(newSummary);
        if (sRes.changed) { newSummary = sRes.res; isChanged = true; }

        const cRes = checkAndReplace(newContent);
        if (cRes.changed) { newContent = cRes.res; isChanged = true; }

        if (isChanged) {
            await connection.execute(
                'UPDATE fs_news SET title = ?, summary = ?, content = ? WHERE id = ?', 
                [newTitle, newSummary, newContent, row.id]
            );
            changedCount++;
        }

        if ((i + 1) % 10 === 0 || i === rows.length - 1) {
            process.stdout.write(`\rĐang xử lý: ${i + 1}/${rows.length} bài (${((i + 1) / rows.length * 100).toFixed(2)}%) | Đã update: ${changedCount} bài`);
        }
    }

    console.log(`\nHOÀN THÀNH! Đã cập nhật tổng cộng ${changedCount} bài viết vào DB.`);
    await connection.end();
}

main().catch(err => {
    console.error("Lỗi:", err);
    process.exit(1);
});
