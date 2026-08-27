const fs = require('fs');
const path = require('path');
const { reloadRules } = require('../models/RuleSetModel');
const ImageModel = require('../models/ImageModel');

class KeywordController {
    static async getAllKeywords(req, res) {
        try {
            const tableParam = req.query.table || 'fs_news';
            const keywordsDataPath = path.join(__dirname, '../../keywords/keywords-content.json');
            const data = JSON.parse(fs.readFileSync(keywordsDataPath, 'utf8'));
            
            // Lấy tất cả từ khóa để count
            const allKeywords = [];
            if(data.group1) allKeywords.push(...data.group1);
            if(data.group2a) allKeywords.push(...data.group2a);
            if(data.group2b) allKeywords.push(...data.group2b);
            if(data.whitelist) allKeywords.push(...data.whitelist);
            
            const counts = await ImageModel.getBulkKeywordStats(allKeywords, tableParam);

            res.json({ success: true, data: data, counts: counts });
        } catch (error) {
            console.error('Lỗi khi đọc keywords:', error);
            res.status(500).json({ success: false, message: 'Lỗi khi đọc keywords: ' + error.message });
        }
    }

    static async saveKeywords(req, res) {
        try {
            const { data } = req.body;
            if (!data || typeof data !== 'object') {
                return res.status(400).json({ success: false, message: 'Dữ liệu không hợp lệ' });
            }

            const keywordsDataPath = path.join(__dirname, '../../keywords/keywords-content.json');
            
            // Hàm tiện ích để làm sạch mảng (xóa rỗng, trim)
            const cleanArray = (arr) => {
                if (!Array.isArray(arr)) return [];
                return arr.map(kw => typeof kw === 'string' ? kw.trim() : kw).filter(kw => kw);
            };

            const newData = {
                group1: cleanArray(data.group1),
                group2a: cleanArray(data.group2a),
                group2b: cleanArray(data.group2b),
                whitelist: cleanArray(data.whitelist)
            };

            // Ghi lại vào file
            fs.writeFileSync(keywordsDataPath, JSON.stringify(newData, null, 2), 'utf8');

            // Cập nhật lại RuleSetModel trong bộ nhớ
            reloadRules();

            res.json({ success: true, message: 'Lưu bộ từ khóa thành công', data: newData });
        } catch (error) {
            console.error('Lỗi khi lưu keywords:', error);
            res.status(500).json({ success: false, message: 'Lỗi khi lưu keywords: ' + error.message });
        }
    }

    static async getKeywordStats(req, res) {
        try {
            const { keyword, table } = req.query;
            const tableParam = table || 'fs_news';
            if (!keyword) {
                return res.status(400).json({ success: false, message: 'Thiếu keyword' });
            }

            const stats = await ImageModel.getKeywordStats(keyword, tableParam);
            res.json({ success: true, keyword, stats });
        } catch (error) {
            console.error('Lỗi khi lấy thống kê từ khóa:', error);
            res.status(500).json({ success: false, message: 'Lỗi khi lấy thống kê: ' + error.message });
        }
    }
}

module.exports = KeywordController;
