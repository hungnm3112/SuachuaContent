const pool = require('../config/database');
const { getActiveRuleSet } = require('../models/RuleSetModel');
const { replaceAllInHTML } = require('../utils/textHelper');

async function main() {
    console.log("BẮT ĐẦU QUÁ TRÌNH UPDATE DATABASE...");
    
    // Sử dụng RuleSetModel thay vì nạp lại từ Excel (đồng bộ)
    const ruleSet = getActiveRuleSet({ query: { keywordSet: '1' } }); // Keyword set 1: Excel
    const replaceRules = ruleSet.replaceRules;
    console.log(`Đã nạp ${replaceRules.length} luật thay thế hợp lệ.`);

    console.log("Đã kết nối CSDL, đang lấy toàn bộ dữ liệu...");
    const [rows] = await pool.query('SELECT id, title, summary, content FROM fs_news ORDER BY id DESC');
    console.log(`Đã lấy ${rows.length} bài viết.`);

    console.log("Đang biên dịch Mega Regex...");
    const plainMegaRegex = ruleSet.plainMegaRegex; // Đã được compile sẵn trong RuleSetModel
    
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
            await pool.query(
                'UPDATE fs_news SET title = ?, summary = ?, content = ? WHERE id = ?', 
                [newTitle, newSummary, newContent, row.id]
            );
            changedCount++;
        }
        
        processedCount++;
        if (processedCount % 500 === 0) {
            console.log(`... đã xử lý ${processedCount}/${totalRows} bài (Cập nhật: ${changedCount})`);
        }
    }

    console.log("==========================================");
    console.log(`HOÀN THÀNH UPDATE! Đã chỉnh sửa ${changedCount} bài viết.`);
    console.log("==========================================");
    
    process.exit(0);
}

main().catch(err => {
    console.error("Lỗi:", err);
    process.exit(1);
});
