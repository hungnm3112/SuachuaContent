const xlsx = require('xlsx');
const mysql = require('mysql2/promise');
const he = require('he');
const fs = require('fs');
const path = require('path');

async function main() {
    console.log("Phase 1: Đọc logic từ file Excel...");
    const workbook = xlsx.readFile('Lọc từ khóa _Nhất, Hàng Đầu_.xlsx');
    const sheet = workbook.Sheets['Thống kê từ khóa'];
    const data = xlsx.utils.sheet_to_json(sheet, { header: 1 });
    
    // Cấu trúc cột: 0: Nhóm, 1: Ngữ cảnh, 2: SL lỗi, 3: SL bài, 4: Từ đổi
    const replaceRules = [];
    for (let i = 1; i < data.length; i++) {
        const row = data[i];
        if (!row || row.length < 5) continue;
        
        const tuKhoa = row[1];
        const thayThe = row[4];
        
        if (tuKhoa && thayThe && thayThe !== 'BỎ QUA') {
            replaceRules.push({
                tuKhoa: tuKhoa.trim(),
                thayThe: thayThe.trim()
            });
        }
    }
    
    console.log(`Đã nạp ${replaceRules.length} luật thay thế hợp lệ.`);

    console.log("Phase 2: Xử lý cơ sở dữ liệu...");
    const connection = await mysql.createConnection({
        host: '127.0.0.1',
        port: 3310,
        user: 'root',
        password: '',
        database: 'suachua_thang'
    });

    console.log("Đã kết nối CSDL, đang lấy dữ liệu...");
    const [rows] = await connection.execute('SELECT id, title, summary, content FROM fs_news');
    console.log(`Đã lấy ${rows.length} bài viết.`);

    let changedCount = 0;
    const previewExamples = [];

    for (const row of rows) {
        if (!row.content && !row.title && !row.summary) continue;

        let originalTitle = row.title || '';
        let originalSummary = row.summary || '';
        let originalContent = row.content || '';

        let newTitle = originalTitle;
        let newSummary = originalSummary;
        let newContent = originalContent;
        let isChanged = false;

        for (const rule of replaceRules) {
            // 1. Trường hợp lưu dạng UTF-8 bình thường
            const tuKhoaPlain = rule.tuKhoa;
            const thayThePlain = rule.thayThe;
            
            // 2. Trường hợp lưu dạng HTML entities decimal (VD: &#212;)
            // encode everything = false, options mặc định của he sẽ encode các ký tự unicode
            // nhưng ta phải cẩn thận không encode các ký tự cơ bản
            // Vì vậy ta chỉ encode chuỗi keyword
            let tuKhoaEncoded = he.encode(rule.tuKhoa, { decimal: true });
            let thayTheEncoded = he.encode(rule.thayThe, { decimal: true });

            const checkAndReplace = (sourceStr) => {
                let changed = false;
                let res = sourceStr;
                if (res.includes(tuKhoaPlain)) {
                    res = res.split(tuKhoaPlain).join(thayThePlain);
                    changed = true;
                }
                if (tuKhoaEncoded !== tuKhoaPlain && res.includes(tuKhoaEncoded)) {
                    res = res.split(tuKhoaEncoded).join(thayTheEncoded);
                    changed = true;
                }
                return { res, changed };
            };

            const tRes = checkAndReplace(newTitle);
            if (tRes.changed) { newTitle = tRes.res; isChanged = true; }

            const sRes = checkAndReplace(newSummary);
            if (sRes.changed) { newSummary = sRes.res; isChanged = true; }

            const cRes = checkAndReplace(newContent);
            if (cRes.changed) { newContent = cRes.res; isChanged = true; }
        }

        if (isChanged) {
            changedCount++;
            
            if (previewExamples.length < 10) {
                previewExamples.push({
                    id: row.id,
                    oldTitle: originalTitle,
                    newTitle: newTitle,
                    oldSummary: originalSummary,
                    newSummary: newSummary,
                    oldContent: originalContent.substring(0, 500) + '...',
                    newContent: newContent.substring(0, 500) + '...',
                });
            }
        }
    }

    console.log(`Có tổng cộng ${changedCount} bài viết sẽ bị thay đổi.`);
    
    // Xuất ra file json để bot đọc và tạo markdown artifact
    fs.writeFileSync('preview_data.json', JSON.stringify({
        totalChanged: changedCount,
        examples: previewExamples
    }, null, 2), 'utf-8');
    
    console.log("Phase 3: Đã xuất preview_data.json");
    await connection.end();
}

main().catch(err => {
    console.error(err);
    process.exit(1);
});
