const pool = require('../config/database');
const { getTableConfig } = require('../utils/linkHelper');

class ArticleModel {
    static async countArticles(tableParam) {
        const { table, whereClause } = getTableConfig(tableParam);
        const sql = `
          SELECT COUNT(id) as total
          FROM ${table}
          WHERE ${whereClause}
        `;
        const [rows] = await pool.query(sql);
        return { total: rows[0]?.total || 0, table };
    }

    static async getArticlesBatchByCursor(tableParam, lastId = null, limit = 150) {
        const { table, whereClause } = getTableConfig(tableParam);
        const params = [];
        let cursorCondition = '';
        if (lastId !== null && lastId !== undefined) {
            cursorCondition = ' AND id < ?';
            params.push(lastId);
        }
        params.push(limit);

        const sql = `
          SELECT id, title, summary, content, category_alias, alias, created_time
          FROM ${table}
          WHERE ${whereClause}${cursorCondition}
          ORDER BY id DESC
          LIMIT ?
        `;
        const [rows] = await pool.query(sql, params);
        return { rows, table };
    }

    static async getArticles(tableParam, limit, offset) {
        const { table, whereClause } = getTableConfig(tableParam);
        const sql = `
          SELECT id, title, summary, content, category_alias, category_name, alias, image, created_time 
          FROM ${table} 
          WHERE ${whereClause}
          ORDER BY created_time DESC 
          LIMIT ? OFFSET ?
        `;
        const [rows] = await pool.query(sql, [limit, offset]);
        return { rows, table };
    }

    static async getArticlesByCategory(tableParam, aliasesArray, limit, offset) {
        const { table, whereClause: baseWhere } = getTableConfig(tableParam);
        
        let whereClause = baseWhere;
        const queryParams = [];
        const countParams = [];
        
        if (aliasesArray && aliasesArray.length > 0) {
            const placeholders = aliasesArray.map(() => '?').join(',');
            whereClause += ` AND category_alias IN (${placeholders})`;
            queryParams.push(...aliasesArray);
            countParams.push(...aliasesArray);
        }
        
        queryParams.push(limit, offset);
        
        const sql = `
          SELECT id, title, summary, content, category_alias, category_name, alias, image, created_time 
          FROM ${table} 
          WHERE ${whereClause}
          ORDER BY created_time DESC 
          LIMIT ? OFFSET ?
        `;
        
        const countSql = `
          SELECT COUNT(id) as total
          FROM ${table}
          WHERE ${whereClause}
        `;
        
        const [rows] = await pool.query(sql, queryParams);
        const [countRows] = await pool.query(countSql, countParams);
        
        return { 
            rows, 
            table, 
            totalCount: countRows[0].total 
        };
    }

    static async getAllArticles(tableParam) {
        const { table, whereClause } = getTableConfig(tableParam);
        const sql = `
          SELECT id, title, summary, content, category_alias, category_name, alias, image, created_time 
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
          SELECT id, title, summary, content, category_alias, category_name, alias, image, created_time 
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

    static async getCategories(tableParam) {
        let catTable = tableParam === 'fs_contents' ? 'fs_contents_categories' : 'fs_news_categories';
        const { table, whereClause } = getTableConfig(tableParam);
        
        // Fetch article counts per category
        const countSql = `
          SELECT category_alias, COUNT(id) as article_count
          FROM ${table}
          WHERE ${whereClause}
          GROUP BY category_alias
        `;
        const [countRows] = await pool.query(countSql);
        const countMap = {};
        for (const countRow of countRows) {
            if (countRow.category_alias) {
                countMap[countRow.category_alias] = countRow.article_count;
            }
        }

        const sql = `
          SELECT id, name as category_name, alias as category_alias, parent_id, level 
          FROM ${catTable} 
          WHERE published = 1
          ORDER BY level ASC, ordering ASC, id ASC
        `;
        const [rows] = await pool.query(sql);
        
        // Build a hierarchical list
        const categories = [];
        const map = {};
        
        // First pass: put all in map
        for (const row of rows) {
            map[row.id] = { ...row, children: [], count: countMap[row.category_alias] || 0 };
        }
        
        // Second pass: assign children to parents
        for (const row of rows) {
            if (row.parent_id && map[row.parent_id]) {
                map[row.parent_id].children.push(map[row.id]);
            } else {
                categories.push(map[row.id]);
            }
        }
        
        // Third pass: recursively compute total counts
        function computeCounts(node) {
            let total = node.count;
            for (const child of node.children) {
                total += computeCounts(child);
            }
            node.total_count = total;
            return total;
        }
        
        for (const cat of categories) {
            computeCounts(cat);
        }
        
        return categories;
    }
}

module.exports = ArticleModel;
