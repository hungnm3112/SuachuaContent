const ImageModel = require('../models/ImageModel');
const { getArticleUrl, getEditUrl } = require('../utils/linkHelper');

class ScanResultController {
    static async getIndex(req, res) {
        try {
            const tableParam = req.query.table || 'fs_news';
            const page = parseInt(req.query.page) || 1;
            const limit = 50; // Hiển thị 50 kết quả mỗi trang cho dễ xem
            const offset = (page - 1) * limit;
            const sortByError = req.query.sort === 'error'; // Push errors to top
            
            const stats = await ImageModel.getStats(tableParam);
            const { rows, totalCount } = await ImageModel.getPaginatedResults(tableParam, limit, offset, sortByError);
            
            const totalPages = Math.ceil(totalCount / limit);
            
            // Format rows to inject correct URLs
            const formattedRows = rows.map(row => {
                // getArticleUrl and getEditUrl need an object with `id`, `alias`, `category_alias`
                // since we LEFT JOINed, `row` already has these properties from `fs_news`/`fs_contents`
                const articleUrl = row.alias ? getArticleUrl(row, tableParam) : '#';
                const editUrl = row.article_id ? getEditUrl({ id: row.article_id }, tableParam) : '#';
                
                return {
                    ...row,
                    articleUrl,
                    editUrl
                };
            });
            
            res.render('scan_results', {
                table: tableParam,
                stats,
                results: formattedRows,
                currentPage: page,
                totalPages,
                totalCount,
                sortByError
            });
        } catch (error) {
            console.error('Error in ScanResultController.getIndex:', error);
            res.status(500).send('Đã xảy ra lỗi khi lấy dữ liệu quét ảnh');
        }
    }
}

module.exports = ScanResultController;
