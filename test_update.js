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
        const thayThe = row[4];
        
        if (tuKhoa && thayThe && thayThe !== 'BỎ QUA') {
            replaceRules.push({
                tuKhoa: tuKhoa.trim(),
                thayThe: thayThe.trim(),
                tuKhoaEncoded: he.encode(tuKhoa.trim(), { decimal: true }),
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
    const [rows] = await connection.execute('SELECT id, title, summary, content FROM fs_news WHERE id = 10234');
    console.log(`Đã lấy ${rows.length} bài viết.`);

    let changedCount = 0;
    let processedCount = 0;
    const totalRows = rows.length;
    
    console.log("Đang tiến hành phân tích và update các bài viết...");
    
    for (const row of rows) {
        processedCount++;
        const percent = ((processedCount / totalRows) * 100).toFixed(2);
        process.stdout.write(`\rĐang xử lý: ${processedCount}/${totalRows} bài (${percent}%) | Đã update: ${changedCount} bài`);

        if (!row.content && !row.title && !row.summary) continue;

        let newTitle = row.title || '';
        let newSummary = row.summary || '';
        let newContent = row.content || '';
        let isChanged = false;

        for (const rule of replaceRules) {
            const tuKhoaPlain = rule.tuKhoa;
            const thayThePlain = rule.thayThe;
            const tuKhoaEncoded = rule.tuKhoaEncoded;
            const thayTheEncoded = rule.thayTheEncoded;

            const heLib = require('he');
            const createEntityTolerantRegex = (string) => {
                let escaped = String(string).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                let pattern = '';
                for (const char of escaped) {
                    if (char.charCodeAt(0) > 127) {
                        const dec = heLib.encode(char, {decimal: true});
                        const named = heLib.encode(char, {useNamedReferences: true});
                        const opts = [char];
                        if (dec !== char) opts.push(dec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
                        if (named !== dec && named !== char) opts.push(named.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
                        pattern += `(?:${opts.join('|')})`;
                    } else {
                        if (char === ' ') pattern += '(?:\\s|&nbsp;)+';
                        else pattern += char;
                    }
                }
                return new RegExp(pattern, 'gi');
            };
            const replaceOutsideHTML = (html, searchRegex, replacement) => {
                if (!html) return html;
                return html.split(/(<[^>]+>)/g).map(chunk => {
                    if (chunk.startsWith('<') && chunk.endsWith('>')) {
                        return chunk; // Bỏ qua mã HTML
                    }
                    return chunk.replace(searchRegex, replacement); // Chỉ thay thế đoạn text
                }).join('');
            };

            const checkAndReplace = (sourceStr) => {
                let res = sourceStr;
                
                const regexPlain = createEntityTolerantRegex(tuKhoaPlain);
                res = replaceOutsideHTML(res, regexPlain, String(thayThePlain));
                
                // We no longer need the second pass because createEntityTolerantRegex handles both!
                
                return { res, changed: res !== sourceStr };
            };

            const tRes = checkAndReplace(newTitle);
            if (tRes.changed) { newTitle = tRes.res; isChanged = true; }

            const sRes = checkAndReplace(newSummary);
            if (sRes.changed) { newSummary = sRes.res; isChanged = true; }

            const cRes = checkAndReplace(newContent);
            if (cRes.changed) { newContent = cRes.res; isChanged = true; }
        }

        if (isChanged) {
            // Update bài viết vào DB
            await connection.execute(
                'UPDATE fs_news SET title = ?, summary = ?, content = ? WHERE id = ?', 
                [newTitle, newSummary, newContent, row.id]
            );
            changedCount++;
        }
    }

    console.log(`\nHOÀN THÀNH! Đã cập nhật tổng cộng ${changedCount} bài viết vào DB.`);
    await connection.end();
}

main().catch(err => {
    console.error("Lỗi:", err);
    process.exit(1);
});
