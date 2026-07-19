const mysql = require('mysql2/promise');
const he = require('he');
const xlsx = require('xlsx');

async function run() {
    console.log("Đang nạp luật BỎ QUA từ Excel...");
    const workbook = xlsx.readFile('Lọc từ khóa _Nhất, Hàng Đầu_.xlsx');
    const sheet = workbook.Sheets['Thống kê từ khóa'];
    const excelData = xlsx.utils.sheet_to_json(sheet, { header: 1 });
    const ignoreRules = [];
    
    for (let i = 1; i < excelData.length; i++) {
        const row = excelData[i];
        if (!row || row.length < 5) continue;
        const tuKhoa = row[1];
        const thayThe = row[4];
        if (tuKhoa && thayThe && thayThe.trim() === 'BỎ QUA') {
            ignoreRules.push(tuKhoa.trim());
        }
    }
    
    console.log(`Đã nạp ${ignoreRules.length} luật BỎ QUA.`);

    function getIgnoredRanges(text) {
        const ranges = [];
        if (!text) return ranges;
        for (const rule of ignoreRules) {
            const findRanges = (searchStr) => {
                let idx = text.indexOf(searchStr);
                while(idx !== -1) {
                    ranges.push({ start: idx, end: idx + searchStr.length });
                    idx = text.indexOf(searchStr, idx + searchStr.length);
                }
            };
            findRanges(rule);
            const encoded = he.encode(rule, { decimal: true });
            if (encoded !== rule) findRanges(encoded);
        }
        return ranges;
    }

    function isRangeIgnored(mStart, mEnd, ignoredRanges) {
        return ignoredRanges.some(r => Math.max(mStart, r.start) < Math.min(mEnd, r.end));
    }

    function removeNhat(text) {
        if (!text) return text;
        const ignoredRanges = getIgnoredRanges(text);
        const validMatches = [];
        
        const regexXNhat = /([a-zA-ZàáãạảăắằẳẵặâấầẩẫậèéẹẻẽêềếểễệđìíĩỉịòóõọỏôốồổỗộơớờởỡợùúũụủưứừửữựỳỵỷỹýÀÁÃẠẢĂẮẰẲẴẶÂẤẦẨẪẬÈÉẸẺẼÊỀẾỂỄỆĐÌÍĨỈỊÒÓÕỌỎÔỐỒỔỖỘƠỚỜỞỠỢÙÚŨỤỦƯỨỪỬỮỰỲỴỶỸÝ]+)(\s+nhất)/gi;
        let match;
        while ((match = regexXNhat.exec(text)) !== null) {
            const mStart = match.index;
            const mEnd = match.index + match[0].length;
            if (!isRangeIgnored(mStart, mEnd, ignoredRanges)) {
                validMatches.push({
                    start: mStart,
                    end: mEnd,
                    replacement: match[1]
                });
            }
        }
        
        const regexNhat = /(?<=^|[\s.,!?;:"'\(\[\{>\-])(nhất)(?=[\s.,!?;:"'\)\]\}<\-]?|$)/gi;
        while ((match = regexNhat.exec(text)) !== null) {
            const mStart = match.index;
            const mEnd = match.index + match[0].length;
            
            const isOverlap = validMatches.some(m => Math.max(mStart, m.start) < Math.min(mEnd, m.end));
            if (isOverlap) continue;
            
            if (!isRangeIgnored(mStart, mEnd, ignoredRanges)) {
                validMatches.push({
                    start: mStart,
                    end: mEnd,
                    replacement: ''
                });
            }
        }
        
        if (validMatches.length === 0) return text;
        
        validMatches.sort((a, b) => a.start - b.start);
        
        let result = '';
        let cursor = 0;
        for (const m of validMatches) {
            result += text.substring(cursor, m.start);
            result += m.replacement;
            cursor = m.end;
        }
        result += text.substring(cursor);
        return result;
    }

    console.log("Đang kết nối Database...");
    const connection = await mysql.createConnection({
        host: '127.0.0.1',
        port: 3310,
        user: 'root',
        password: '',
        database: 'suachua_thang'
    });
    
    console.log("Đang tải toàn bộ dữ liệu...");
    const [rows] = await connection.execute('SELECT id, title, summary, content FROM fs_news');
    let changedCount = 0;
    
    console.log(`Đang xử lý ${rows.length} bài viết...`);
    for (const row of rows) {
        const newTitle = removeNhat(row.title);
        const newSummary = removeNhat(row.summary);
        const newContent = removeNhat(row.content);
        
        if (newTitle !== row.title || newSummary !== row.summary || newContent !== row.content) {
            await connection.execute(
                'UPDATE fs_news SET title = ?, summary = ?, content = ? WHERE id = ?', 
                [newTitle, newSummary, newContent, row.id]
            );
            changedCount++;
        }
    }
    
    console.log(`Hoàn thành! Đã xoá chữ "nhất" trong ${changedCount} bài viết.`);
    await connection.end();
}

run().catch(console.error);
