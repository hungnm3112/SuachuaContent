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
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `;
        try {
            await pool.query(sql);
            
            // Đảm bảo không mất dữ liệu cũ: Tự động thêm 2 cột mới nếu chưa có
            try { await pool.query("ALTER TABLE hungnm_image ADD COLUMN status VARCHAR(20) DEFAULT 'success'"); } catch (e) {}
            try { await pool.query("ALTER TABLE hungnm_image ADD COLUMN error_message TEXT"); } catch (e) {}
            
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
                SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as total_successes
            FROM hungnm_image 
            WHERE table_name = ?
        `;
        const [rows] = await pool.query(sql, [tableParam]);
        return rows[0] || { total_images: 0, total_articles: 0, total_errors: 0, total_successes: 0 };
    }

    static async getPaginatedResults(tableParam, limit, offset, sortByError) {
        // sortByError: true means ORDER BY status='error' DESC, created_at DESC
        const orderBy = sortByError ? "ORDER BY (hi.status = 'error') DESC, hi.id DESC" : "ORDER BY hi.id DESC";
        
        const sql = `
            SELECT hi.*, a.title, a.alias, a.category_alias 
            FROM hungnm_image hi
            LEFT JOIN ${tableParam} a ON hi.article_id = a.id
            WHERE hi.table_name = ?
            ${orderBy}
            LIMIT ? OFFSET ?
        `;
        
        const countSql = `SELECT COUNT(*) as total FROM hungnm_image WHERE table_name = ?`;
        
        const [rows] = await pool.query(sql, [tableParam, limit, offset]);
        const [countRows] = await pool.query(countSql, [tableParam]);
        
        return {
            rows,
            totalCount: countRows[0].total
        };
    }
}

module.exports = ImageModel;
