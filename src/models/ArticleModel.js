const pool = require('../config/database');
const { getTableConfig } = require('../utils/linkHelper');

class ArticleModel {
    static async getArticles(tableParam, limit, offset) {
        const { table, whereClause } = getTableConfig(tableParam);
        const sql = `
          SELECT id, title, summary, content, category_alias, alias, created_time 
          FROM ${table} 
          WHERE ${whereClause}
          ORDER BY created_time DESC 
          LIMIT ? OFFSET ?
        `;
        const [rows] = await pool.query(sql, [limit, offset]);
        return { rows, table };
    }

    static async getAllArticles(tableParam) {
        const { table, whereClause } = getTableConfig(tableParam);
        const sql = `
          SELECT id, title, summary, content, category_alias, alias, created_time 
          FROM ${table} 
          WHERE ${whereClause}
          ORDER BY created_time DESC 
        `;
        const [rows] = await pool.query(sql);
        return { rows, table, whereClause };
    }
    
    static async searchArticles(tableParam, conditions, queryParams, limit, offset) {
        const { table, whereClause: baseWhere } = getTableConfig(tableParam);
        let whereClause = conditions.length > 0 ? `WHERE (${conditions.join(' OR ')}) AND ${baseWhere}` : `WHERE 0 = 1`;
        
        const sql = `
          SELECT id, title, summary, content, category_alias, alias, created_time 
          FROM ${table} 
          ${whereClause} 
          ORDER BY created_time DESC 
          LIMIT ? OFFSET ?
        `;
        const [rows] = await pool.query(sql, [...queryParams, limit, offset]);
        return { rows, table };
    }

    static async updateArticleField(table, id, field, newContent) {
        // Validate field to prevent SQL injection since field name cannot be parameterized
        const allowedFields = ['content', 'summary', 'title'];
        if (!allowedFields.includes(field)) {
            throw new Error(`Trường ${field} không hợp lệ để cập nhật.`);
        }
        
        const sql = `UPDATE ${table} SET ${field} = ? WHERE id = ?`;
        const [result] = await pool.query(sql, [newContent, id]);
        return result;
    }
}

module.exports = ArticleModel;
