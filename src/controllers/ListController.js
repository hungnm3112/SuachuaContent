const ExcelJS = require('exceljs');
const cheerio = require('cheerio');
const ArticleModel = require('../models/ArticleModel');
const ImageErrorModel = require('../models/ImageErrorModel');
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
            const { rows, table, totalCount } = await ArticleModel.getArticlesByCategory(tableParam, selectedAliases, limit, offset);
            
            const articleIds = rows.map(r => r.id);
            const errorRecords = await ImageErrorModel.getErrorsForArticles(tableParam, articleIds);
            const errorSet = new Set(errorRecords.map(e => `${e.article_id}_${e.image_url}`));

            // Format articles for view
            const articles = rows.map(row => {
                const url = getArticleUrl(row, table);
                const editUrl = getEditUrl(row, table);
                const avatarUrl = row.image ? `https://suachualaptop24h.com/${row.image.replace(/^\/+/, '')}` : null;
                
                // Extract images from content
                const contentImages = [];
                if (row.content) {
                    const $ = cheerio.load(row.content);
                    $('img').each((i, el) => {
                        const src = $(el).attr('src');
                        if (src) contentImages.push(src);
                    });
                }
                
                const allImages = [];
                if (avatarUrl) {
                    allImages.push({
                        url: avatarUrl,
                        type: 'avatar',
                        isError: errorSet.has(`${row.id}_${avatarUrl}`)
                    });
                }
                
                const seen = new Set(avatarUrl ? [avatarUrl] : []);
                for (const src of contentImages) {
                    const finalSrc = src.startsWith('/') ? `https://suachualaptop24h.com${src}` : src;
                    if (!seen.has(finalSrc)) {
                        seen.add(finalSrc);
                        allImages.push({
                            url: finalSrc,
                            type: 'content',
                            isError: errorSet.has(`${row.id}_${finalSrc}`)
                        });
                    }
                }

                return {
                    id: row.id,
                    title: row.title,
                    category_name: row.category_name,
                    created_date: getCreatedDate(row),
                    url: url,
                    editUrl: editUrl,
                    images: allImages
                };
            });

            const totalPages = Math.ceil(totalCount / limit) || 1;
            const pages = [];
            const startPage = Math.max(1, page - 5);
            const endPage = Math.min(totalPages, page + 5);
            for (let i = startPage; i <= endPage; i++) {
                pages.push(i);
            }
            const hasNextPage = page < totalPages;

            res.render('list', {
                articles,
                categories,
                currentPage: page,
                hasNextPage,
                totalPages,
                pages,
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
    
    static async toggleImageError(req, res) {
        try {
            const data = req.body;
            await ImageErrorModel.toggleError(data);
            res.json({ success: true });
        } catch (error) {
            console.error('Error toggling image error:', error);
            res.status(500).json({ success: false, message: error.message });
        }
    }
}

module.exports = ListController;
