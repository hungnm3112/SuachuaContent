const pool = require('../config/database');
const { getActiveRuleSet } = require('../models/RuleSetModel');
const { getIgnoredRanges, isRangeIgnored } = require('../utils/textHelper');

async function run() {
    const ruleSet = getActiveRuleSet({ query: { keywordSet: '1' } });
    const ignoreRules = ruleSet.ignoreRules;
    console.log(`Đã nạp ${ignoreRules.length} luật BỎ QUA từ cấu hình chung.`);

    function removeNhat(text) {
        if (!text) return text;
        const ignoredRanges = getIgnoredRanges(text, ruleSet);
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

    console.log("Đang tải toàn bộ dữ liệu...");
    const [rows] = await pool.query('SELECT id, title, summary, content FROM fs_news');
    let changedCount = 0;
    
    console.log(`Đang xử lý ${rows.length} bài viết...`);
    for (const row of rows) {
        const newTitle = removeNhat(row.title);
        const newSummary = removeNhat(row.summary);
        const newContent = removeNhat(row.content);
        
        if (newTitle !== row.title || newSummary !== row.summary || newContent !== row.content) {
            await pool.query(
                'UPDATE fs_news SET title = ?, summary = ?, content = ? WHERE id = ?', 
                [newTitle, newSummary, newContent, row.id]
            );
            changedCount++;
        }
    }
    
    console.log(`Hoàn thành! Đã xoá chữ "nhất" trong ${changedCount} bài viết.`);
    
    process.exit(0);
}

run().catch(err => {
    console.error(err);
    process.exit(1);
});
