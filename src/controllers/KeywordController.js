const fs = require('fs');
const path = require('path');
const { reloadRules } = require('../models/RuleSetModel');

class KeywordController {
    static async getWhitelist(req, res) {
        try {
            const keywordsDataPath = path.join(__dirname, '../../keywords/keywords-content.json');
            const data = JSON.parse(fs.readFileSync(keywordsDataPath, 'utf8'));
            res.json({ success: true, whitelist: data.whitelist || [] });
        } catch (error) {
            console.error('Lỗi khi đọc whitelist:', error);
            res.status(500).json({ success: false, message: 'Lỗi khi đọc whitelist: ' + error.message });
        }
    }

    static async saveWhitelist(req, res) {
        try {
            const { whitelist } = req.body;
            if (!Array.isArray(whitelist)) {
                return res.status(400).json({ success: false, message: 'Dữ liệu whitelist không hợp lệ' });
            }

            const keywordsDataPath = path.join(__dirname, '../../keywords/keywords-content.json');
            const data = JSON.parse(fs.readFileSync(keywordsDataPath, 'utf8'));
            
            // Xóa các phần tử rỗng và các khoảng trắng thừa
            const cleanedWhitelist = whitelist
                .map(kw => kw.trim())
                .filter(kw => kw.length > 0);

            data.whitelist = cleanedWhitelist;

            // Ghi lại vào file
            fs.writeFileSync(keywordsDataPath, JSON.stringify(data, null, 2), 'utf8');

            // Cập nhật lại RuleSetModel trong bộ nhớ
            reloadRules();

            res.json({ success: true, message: 'Lưu whitelist thành công', whitelist: cleanedWhitelist });
        } catch (error) {
            console.error('Lỗi khi lưu whitelist:', error);
            res.status(500).json({ success: false, message: 'Lỗi khi lưu whitelist: ' + error.message });
        }
    }
}

module.exports = KeywordController;
