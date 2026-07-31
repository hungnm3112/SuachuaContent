const ImageModel = require('../models/ImageModel');
const { getArticleUrl, getEditUrl } = require('../utils/linkHelper');
const { getActiveRuleSet } = require('../models/RuleSetModel');
const { highlightText } = require('../utils/textHelper');

class ScanResultController {
    static async getIndex(req, res) {
        try {
            const tableParam = req.query.table || 'fs_news';
            const page = parseInt(req.query.page) || 1;
            const validLimits = [50, 100, 200, 500];
            let limit = parseInt(req.query.limit);
            if (!validLimits.includes(limit)) limit = 50; // Default to 50
            const offset = (page - 1) * limit;
            const filterType = req.query.filter || ''; // Get filter from URL
            const searchKeyword = req.query.search || ''; // Get search keyword
            
            const stats = await ImageModel.getStats(tableParam);
            const ruleSet = getActiveRuleSet(req);
            
            const { rows, totalCount } = await ImageModel.getResultsByFilter(tableParam, filterType, limit, offset, ruleSet, searchKeyword);
            
            const totalPages = Math.ceil(totalCount / limit);
            
            const formattedRows = rows.map(row => {
                // getArticleUrl and getEditUrl need an object with `id`, `alias`, `category_alias`
                // row already has alias, category_alias. We need to pass article_id as id.
                const rowForLink = { ...row, id: row.article_id };
                const articleUrl = row.alias ? getArticleUrl(rowForLink, tableParam) : '#';
                const editUrl = row.article_id ? getEditUrl(rowForLink, tableParam) : '#';
                
                // If filtering by keyword or just displaying, we might want to highlight
                // But only if it's a success image with keywords
                let displayHtml = row.text_in_image;
                let isKeywordViolation = false;
                
                if (row.status === 'success' && row.text_in_image) {
                    const { textMatchesKeywords } = require('../utils/textHelper');
                    if (textMatchesKeywords(row.text_in_image, ruleSet)) {
                        isKeywordViolation = true;
                        displayHtml = highlightText(row.text_in_image, ruleSet);
                    }
                }
                
                let formattedDate = 'N/A';
                if (row.created_time) {
                    const d = new Date(row.created_time);
                    formattedDate = d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
                }
                
                return {
                    ...row,
                    articleUrl,
                    editUrl,
                    displayHtml,
                    isKeywordViolation,
                    formattedDate
                };
            });
            
            res.render('scan_results', {
                table: tableParam,
                stats,
                results: formattedRows,
                currentPage: page,
                totalPages,
                totalCount,
                filterType,
                limit,
                searchKeyword
            });
        } catch (error) {
            console.error('Error in ScanResultController.getIndex:', error);
            res.status(500).send('Đã xảy ra lỗi khi lấy dữ liệu quét ảnh');
        }
    }
}

module.exports = ScanResultController;
