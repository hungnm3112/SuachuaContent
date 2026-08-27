const pool = require('../config/database');

class ImageModel {
    static async initTable() {
        const sql = `
            CREATE TABLE IF NOT EXISTS hungnm_image (
                id INT AUTO_INCREMENT PRIMARY KEY,
                table_name VARCHAR(50) NOT NULL COMMENT 'Bảng chứa bài viết (fs_news/fs_contents)',
                article_id INT NOT NULL COMMENT 'ID bài viết',
                image_url TEXT NOT NULL COMMENT 'Đường dẫn ảnh',
                text_in_image TEXT COMMENT 'Text trích xuất từ ảnh',
                status VARCHAR(20) DEFAULT 'success' COMMENT 'Trạng thái xử lý (success/error)',
                error_message TEXT COMMENT 'Nội dung lỗi nếu có',
                resolve_status VARCHAR(20) DEFAULT 'pending' COMMENT 'Trạng thái xử lý lỗi (pending/fixed/ignored)',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `;
        try {
            await pool.query(sql);

            try { await pool.query("ALTER TABLE hungnm_image ADD COLUMN status VARCHAR(20) DEFAULT 'success'"); } catch (e) {}
            try { await pool.query("ALTER TABLE hungnm_image ADD COLUMN error_message TEXT"); } catch (e) {}
            try { await pool.query("ALTER TABLE hungnm_image ADD COLUMN resolve_status VARCHAR(20) DEFAULT 'pending'"); } catch (e) {}
            try { await pool.query("ALTER TABLE hungnm_image DROP COLUMN isFixed"); } catch (e) {}

            console.log("Table 'hungnm_image' checked/created successfully.");
        } catch (error) {
            console.error("Error creating 'hungnm_image' table:", error);
        }
    }

    static async saveText(data) {
        const { article_id, table_name, image_url, text_in_image } = data;
        if (!text_in_image) return;

        const checkSql = `SELECT id FROM hungnm_image WHERE article_id = ? AND table_name = ? AND image_url = ? LIMIT 1`;
        const [rows] = await pool.query(checkSql, [article_id, table_name, image_url]);

        if (rows.length === 0) {
            const insertSql = `
                INSERT INTO hungnm_image 
                (article_id, table_name, image_url, text_in_image, status, error_message) 
                VALUES (?, ?, ?, ?, 'success', NULL)
            `;
            await pool.query(insertSql, [article_id, table_name, image_url, text_in_image]);
        } else {
            const updateSql = `UPDATE hungnm_image SET text_in_image = ?, status = 'success', error_message = NULL WHERE id = ?`;
            await pool.query(updateSql, [text_in_image, rows[0].id]);
        }
    }

    static async saveError(data, errorMessage) {
        const { article_id, table_name, image_url } = data;

        const checkSql = `SELECT id FROM hungnm_image WHERE article_id = ? AND table_name = ? AND image_url = ? LIMIT 1`;
        const [rows] = await pool.query(checkSql, [article_id, table_name, image_url]);

        if (rows.length === 0) {
            const insertSql = `
                INSERT INTO hungnm_image 
                (article_id, table_name, image_url, status, error_message) 
                VALUES (?, ?, ?, 'error', ?)
            `;
            await pool.query(insertSql, [article_id, table_name, image_url, errorMessage]);
        } else {
            const updateSql = `UPDATE hungnm_image SET status = 'error', error_message = ? WHERE id = ?`;
            await pool.query(updateSql, [errorMessage, rows[0].id]);
        }
    }

    static async getAllImageTexts(table_name, articleIds) {
        if (!articleIds || articleIds.length === 0) return [];

        const placeholders = articleIds.map(() => '?').join(',');
        const sql = `
            SELECT article_id, image_url, text_in_image 
            FROM hungnm_image 
            WHERE table_name = ? AND article_id IN (${placeholders})
        `;

        const [rows] = await pool.query(sql, [table_name, ...articleIds]);
        return rows;
    }

    static async getStats(tableParam) {
        const sql = `
            SELECT 
                COUNT(*) as total_images,
                COUNT(DISTINCT article_id) as total_articles,
                SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as total_errors,
                SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as total_successes,
                SUM(CASE WHEN resolve_status = 'fixed' THEN 1 ELSE 0 END) as total_fixed
            FROM hungnm_image 
            WHERE table_name = ?
        `;
        const [rows] = await pool.query(sql, [tableParam]);
        return rows[0] || { total_images: 0, total_articles: 0, total_errors: 0, total_successes: 0, total_fixed: 0 };
    }

    static async getResultsByFilter(tableParam, filterType, limit, offset, ruleSet, searchKeyword, categoryAliases = []) {
        let whereClause = "hi.table_name = ?";
        let orderBy = "ORDER BY a.created_time DESC, hi.id DESC";
        const params = [tableParam];

        if (categoryAliases && categoryAliases.length > 0) {
            const placeholders = categoryAliases.map(() => '?').join(',');
            whereClause += ` AND a.category_alias IN (${placeholders})`;
            params.push(...categoryAliases);
        }

        if (filterType === 'error_all') {
            whereClause += " AND (resolve_status = 'pending' OR resolve_status IS NULL)";
            orderBy = "ORDER BY (hi.status = 'error') DESC, a.created_time DESC, hi.id DESC";
        } else if (filterType === 'error_404') {
            whereClause += " AND hi.status = 'error' AND hi.error_message LIKE '%404%' AND (resolve_status = 'pending' OR resolve_status IS NULL)";
        } else if (filterType === 'error_timeout') {
            whereClause += " AND hi.status = 'error' AND hi.error_message LIKE '%Timeout%' AND (resolve_status = 'pending' OR resolve_status IS NULL)";
        } else if (filterType === 'error_invalid_url') {
            whereClause += " AND hi.status = 'error' AND hi.error_message LIKE '%Invalid URL%' AND (resolve_status = 'pending' OR resolve_status IS NULL)";
        } else if (filterType === 'error_decode') {
            whereClause += " AND hi.status = 'error' AND hi.error_message LIKE '%decode%' AND (resolve_status = 'pending' OR resolve_status IS NULL)";
        } else if (filterType === 'success') {
            whereClause += " AND hi.status = 'success'";
        } else if (filterType === 'error_keyword') {
            whereClause += " AND hi.status = 'success' AND (resolve_status = 'pending' OR resolve_status IS NULL)";
        } else if (filterType === 'fixed') {
            whereClause += " AND resolve_status = 'fixed'";
        } else if (filterType === 'ignored') {
            whereClause += " AND resolve_status = 'ignored'";
        }

        if (searchKeyword && searchKeyword.trim() !== '') {
            const likeStr = '%' + searchKeyword.trim() + '%';
            whereClause += " AND (hi.text_in_image LIKE ? OR hi.error_message LIKE ?)";
            params.push(likeStr, likeStr);
        }

        const sql = `
            SELECT hi.*, a.title, a.alias, a.category_alias, a.created_time 
            FROM hungnm_image hi
            LEFT JOIN ${tableParam} a ON hi.article_id = a.id
            WHERE ${whereClause}
            ${orderBy}
            ${filterType === 'error_keyword' ? '' : 'LIMIT ? OFFSET ?'}
        `;

        const countSql = `SELECT COUNT(*) as total FROM hungnm_image hi LEFT JOIN ${tableParam} a ON hi.article_id = a.id WHERE ${whereClause}`;

        if (filterType !== 'error_keyword') {
            const countParams = [...params];
            params.push(limit, offset);
            const [rows] = await pool.query(sql, params);
            const [countRows] = await pool.query(countSql, countParams);
            return {
                rows,
                totalCount: countRows[0].total
            };
        } else {
            const [allRows] = await pool.query(sql, params);
            const { textMatchesKeywords } = require('../utils/textHelper');
            const errorRows = allRows.filter(row => textMatchesKeywords(row.text_in_image, ruleSet));

            const paginatedRows = errorRows.slice(offset, offset + limit);

            return {
                rows: paginatedRows,
                totalCount: errorRows.length
            };
        }
    }

    static async updateResolveStatus(id, status) {
        const sql = `UPDATE hungnm_image SET resolve_status = ? WHERE id = ?`;
        await pool.query(sql, [status, id]);
    }

    static async getKeywordStats(keyword, tableParam) {
        const likeStr = '%' + keyword + '%';
        const sql = `
            SELECT hi.article_id, a.category_alias, hi.image_url, a.title 
            FROM hungnm_image hi
            LEFT JOIN ${tableParam} a ON hi.article_id = a.id
            WHERE hi.table_name = ? AND hi.status = 'success' AND hi.text_in_image LIKE ?
        `;
        
        const [rows] = await pool.query(sql, [tableParam, likeStr]);
        
        const stats = {
            total: rows.length,
            categories: {}
        };
        
        for (const row of rows) {
            const cat = row.category_alias || 'Khác';
            if (!stats.categories[cat]) {
                stats.categories[cat] = {
                    count: 0,
                    articles: {}
                };
            }
            stats.categories[cat].count++;
            
            // Dùng object để gộp các ảnh chung một bài viết
            if (!stats.categories[cat].articles[row.article_id]) {
                stats.categories[cat].articles[row.article_id] = {
                    article_id: row.article_id,
                    title: row.title,
                    images: []
                };
            }
            stats.categories[cat].articles[row.article_id].images.push(row.image_url);
        }
        
        // Chuyển articles từ object sang mảng
        for (const cat in stats.categories) {
            stats.categories[cat].articles = Object.values(stats.categories[cat].articles);
        }
        
        return stats;
    }

    static async getBulkKeywordStats(keywords, tableParam) {
        if (!keywords || keywords.length === 0) return {};
        
        const sql = `SELECT text_in_image FROM hungnm_image WHERE table_name = ? AND status = 'success'`;
        const [rows] = await pool.query(sql, [tableParam]);
        
        const counts = {};
        keywords.forEach(kw => counts[kw] = 0);
        
        for (const row of rows) {
            const text = row.text_in_image;
            if (!text) continue;
            const lowerText = text.toLowerCase();
            
            for (const kw of keywords) {
                if (lowerText.includes(kw.toLowerCase())) {
                    counts[kw]++;
                }
            }
        }
        
        return counts;
    }
}

module.exports = ImageModel;
