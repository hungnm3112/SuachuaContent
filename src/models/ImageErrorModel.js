const pool = require('../config/database');

class ImageErrorModel {
    static async initTable() {
        const sql = `
            CREATE TABLE IF NOT EXISTS hungnm_errors_image (
                id INT AUTO_INCREMENT PRIMARY KEY,
                table_name VARCHAR(50) NOT NULL COMMENT 'Bảng chứa bài viết (fs_news/fs_contents)',
                article_id INT NOT NULL COMMENT 'ID bài viết',
                article_title VARCHAR(255) COMMENT 'Tiêu đề bài viết (cho báo cáo)',
                article_url VARCHAR(500) COMMENT 'Link xem bài (cho báo cáo)',
                article_edit_url VARCHAR(500) COMMENT 'Link sửa bài (cho báo cáo)',
                image_url TEXT NOT NULL COMMENT 'Đường dẫn ảnh vi phạm',
                image_type VARCHAR(50) COMMENT 'Loại ảnh: avatar hoặc content',
                text_in_image TEXT COMMENT 'Text trích xuất từ ảnh',
                status TINYINT DEFAULT 0 COMMENT 'Trạng thái: 0 - Mới phát hiện, 1 - Đã sửa',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
        `;
        try {
            await pool.query(sql);
            try {
                await pool.query("ALTER TABLE hungnm_errors_image ADD COLUMN text_in_image TEXT COMMENT 'Text trích xuất từ ảnh' AFTER image_type");
            } catch (e) {
                // Ignore error if column already exists
            }
            console.log("Table 'hungnm_errors_image' checked/created successfully.");
        } catch (error) {
            console.error("Error creating 'hungnm_errors_image' table:", error);
        }
    }

    static async toggleError(data) {
        const { article_id, table_name, image_url, is_error, article_title, article_url, article_edit_url, image_type, text_in_image } = data;
        
        if (is_error) {
            // Check if exists
            const checkSql = `SELECT id FROM hungnm_errors_image WHERE article_id = ? AND table_name = ? AND image_url = ? LIMIT 1`;
            const [rows] = await pool.query(checkSql, [article_id, table_name, image_url]);
            
            if (rows.length === 0) {
                const insertSql = `
                    INSERT INTO hungnm_errors_image 
                    (article_id, table_name, image_url, article_title, article_url, article_edit_url, image_type, text_in_image, status) 
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
                `;
                await pool.query(insertSql, [article_id, table_name, image_url, article_title, article_url, article_edit_url, image_type, text_in_image || null]);
            } else {
                if (text_in_image) {
                    const updateSql = `UPDATE hungnm_errors_image SET text_in_image = ? WHERE id = ?`;
                    await pool.query(updateSql, [text_in_image, rows[0].id]);
                }
            }
        } else {
            // Delete error
            const deleteSql = `DELETE FROM hungnm_errors_image WHERE article_id = ? AND table_name = ? AND image_url = ?`;
            await pool.query(deleteSql, [article_id, table_name, image_url]);
        }
    }

    static async getErrorsForArticles(table_name, articleIds) {
        if (!articleIds || articleIds.length === 0) return [];
        
        const placeholders = articleIds.map(() => '?').join(',');
        const sql = `
            SELECT article_id, image_url 
            FROM hungnm_errors_image 
            WHERE table_name = ? AND article_id IN (${placeholders})
        `;
        
        const [rows] = await pool.query(sql, [table_name, ...articleIds]);
        return rows;
    }
}

module.exports = ImageErrorModel;
