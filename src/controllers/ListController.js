const ExcelJS = require('exceljs');
const ArticleModel = require('../models/ArticleModel');
const { getArticleUrl, getEditUrl, getCreatedDate, getTableConfig } = require('../utils/linkHelper');
const he = require('he');

class ListController {
    static async getIndex(req, res) {
        try {
            const page = parseInt(req.query.page) || 1;
            const limit = 9;
            const offset = (page - 1) * limit;
            const tableParam = req.query.table || 'fs_news';
            const categoryAlias = req.query.category || null;

            // Fetch categories for the filter bar
            const categories = await ArticleModel.getCategories(tableParam);

            // Find all aliases that fall under the selected category (including itself)
            let selectedAliases = [];
            if (categoryAlias) {
                function findNode(nodes, target) {
                    for (const node of nodes) {
                        if (node.category_alias === target) return node;
                        if (node.children) {
                            const found = findNode(node.children, target);
                            if (found) return found;
                        }
                    }
                    return null;
                }
                const targetNode = findNode(categories, categoryAlias);
                if (targetNode) {
                    function extractAliases(node) {
                        selectedAliases.push(node.category_alias);
                        if (node.children) {
                            node.children.forEach(extractAliases);
                        }
                    }
                    extractAliases(targetNode);
                } else {
                    selectedAliases.push(categoryAlias);
                }
            }

            // Fetch articles
            const { rows, table } = await ArticleModel.getArticlesByCategory(tableParam, selectedAliases, limit, offset);
            
            // Format articles for view
            const articles = rows.map(row => {
                const url = getArticleUrl(row, table);
                const editUrl = getEditUrl(row, table);
                const imageUrl = row.image ? `https://suachualaptop24h.com/${row.image.replace(/^\/+/, '')}` : 'https://placehold.co/300x200?text=No+Image';

                return {
                    id: row.id,
                    title: row.title,
                    image: imageUrl,
                    category_name: row.category_name,
                    created_date: getCreatedDate(row),
                    url: url,
                    editUrl: editUrl
                };
            });

            // Check if there are more pages
            const hasNextPage = rows.length === limit;

            res.render('list', {
                articles,
                categories,
                currentPage: page,
                hasNextPage: hasNextPage,
                currentTable: tableParam,
                currentCategory: categoryAlias
            });

        } catch (error) {
            console.error('Error in ListController.getIndex:', error);
            res.status(500).send('Đã xảy ra lỗi: ' + error.message);
        }
    }

    static async getExportList(req, res) {
        try {
            const tableParam = req.query.table || 'fs_news';
            const categoryAlias = req.query.category || null;
            
            const categories = await ArticleModel.getCategories(tableParam);
            let selectedAliases = [];
            if (categoryAlias) {
                function findNode(nodes, target) {
                    for (const node of nodes) {
                        if (node.category_alias === target) return node;
                        if (node.children) {
                            const found = findNode(node.children, target);
                            if (found) return found;
                        }
                    }
                    return null;
                }
                const targetNode = findNode(categories, categoryAlias);
                if (targetNode) {
                    function extractAliases(node) {
                        selectedAliases.push(node.category_alias);
                        if (node.children) {
                            node.children.forEach(extractAliases);
                        }
                    }
                    extractAliases(targetNode);
                } else {
                    selectedAliases.push(categoryAlias);
                }
            }
            
            // To export all for current filter, we can use a large limit
            const limit = 10000;
            const offset = 0;
            
            const { rows, table } = await ArticleModel.getArticlesByCategory(tableParam, selectedAliases, limit, offset);

            const workbook = new ExcelJS.Workbook();
            const worksheet = workbook.addWorksheet('Danh sach bai viet');
            
            worksheet.columns = [
                { header: 'ID', key: 'id', width: 10 },
                { header: 'Ảnh (URL)', key: 'image', width: 50 },
                { header: 'Tiêu đề', key: 'title', width: 80 },
                { header: 'Danh mục', key: 'category', width: 25 },
                { header: 'Ngày tạo', key: 'created', width: 20 },
                { header: 'Link xem', key: 'url', width: 40 },
                { header: 'Link sửa', key: 'editUrl', width: 40 }
            ];
            worksheet.getRow(1).font = { bold: true };

            rows.forEach(row => {
                const url = getArticleUrl(row, table);
                const editUrl = getEditUrl(row, table);
                const imageUrl = row.image ? `https://suachualaptop24h.com/${row.image.replace(/^\/+/, '')}` : '';

                worksheet.addRow({
                    id: row.id,
                    image: { text: imageUrl, hyperlink: imageUrl },
                    title: he.decode(row.title || ''),
                    category: row.category_name,
                    created: getCreatedDate(row),
                    url: { text: url, hyperlink: url },
                    editUrl: { text: editUrl, hyperlink: editUrl }
                });
            });

            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', 'attachment; filename="Danh_sach_bai_viet.xlsx"');

            await workbook.xlsx.write(res);
            res.end();
        } catch (error) {
            console.error('Error in ListController.getExportList:', error);
            res.status(500).send('Đã xảy ra lỗi khi xuất file');
        }
    }
}

module.exports = ListController;
