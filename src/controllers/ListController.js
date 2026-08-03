const ExcelJS = require('exceljs');
const cheerio = require('cheerio');
const ArticleModel = require('../models/ArticleModel');
const ImageErrorModel = require('../models/ImageErrorModel');
const ImageModel = require('../models/ImageModel');
const { getActiveRuleSet } = require('../models/RuleSetModel');
const { textMatchesKeywords, highlightText } = require('../utils/textHelper');
const { getArticleUrl, getEditUrl, getCreatedDate, getTableConfig } = require('../utils/linkHelper');
const axios = require('axios'); // Để gọi API sang Python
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
            
            const textRecords = await ImageModel.getAllImageTexts(tableParam, articleIds);
            const textMap = new Map(textRecords.map(t => [`${t.article_id}_${t.image_url}`, t.text_in_image]));
            
            const currentRuleSet = getActiveRuleSet(req);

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
                    const avatarKey = `${row.id}_${avatarUrl}`;
                    const extracted = textMap.get(avatarKey) || '';
                    allImages.push({
                        url: avatarUrl,
                        type: 'avatar',
                        isError: errorSet.has(avatarKey),
                        extractedText: extracted,
                        highlightedText: highlightText(extracted, currentRuleSet)
                    });
                }
                
                const seen = new Set(avatarUrl ? [avatarUrl] : []);
                for (const src of contentImages) {
                    const finalSrc = src.startsWith('/') ? `https://suachualaptop24h.com${src}` : src;
                    if (!seen.has(finalSrc)) {
                        seen.add(finalSrc);
                        const imgKey = `${row.id}_${finalSrc}`;
                        const extracted = textMap.get(imgKey) || '';
                        allImages.push({
                            url: finalSrc,
                            type: 'content',
                            isError: errorSet.has(imgKey),
                            extractedText: extracted,
                            highlightedText: highlightText(extracted, currentRuleSet)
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

    static async resolveImageError(req, res) {
        try {
            const { id, status } = req.body;
            if (!id || !status) return res.status(400).json({ success: false, message: 'Missing image ID or status' });
            
            if (!['ignored', 'fixed'].includes(status)) {
                return res.status(400).json({ success: false, message: 'Invalid status' });
            }
            
            await ImageModel.updateResolveStatus(id, status);
            res.json({ success: true });
        } catch (error) {
            console.error('Error resolving image error:', error);
            res.status(500).json({ success: false, message: error.message });
        }
    }
    
    static async autoScanImage(req, res) {
        try {
            const data = req.body;
            // data includes: article_id, table_name, image_url, image_type, article_title, article_url, article_edit_url
            
            // 1. Gọi NodeJS Google Translate OCR Service
            let extractedText;
            try {
                const GoogleOcrService = require('../services/GoogleOcrService');
                extractedText = await GoogleOcrService.extractText(data.image_url);
            } catch (err) {
                console.error("Google OCR Error:", err.message);
                try {
                    await ImageModel.saveError(data, "Lỗi khi quét ảnh: " + err.message);
                } catch (dbErr) { console.error("Error saving OCR error to DB:", dbErr); }
                return res.status(500).json({ success: false, message: "Lỗi OCR: " + err.message });
            }
            
            // 2. Dùng textHelper để dò từ khóa cấm
            const ruleSet = getActiveRuleSet(req);
            const isError = textMatchesKeywords(extractedText, ruleSet);
            
            // 3. Cập nhật trạng thái vào DB
            data.is_error = isError;
            data.text_in_image = extractedText;
            await ImageErrorModel.toggleError(data);
            await ImageModel.saveText(data);
            
            res.json({ 
                success: true, 
                is_error: isError,
                extracted_text: extractedText,
                highlighted_text: highlightText(extractedText, ruleSet)
            });
            
        } catch (error) {
            console.error('Error auto scanning image:', error);
            res.status(500).json({ success: false, message: error.message });
        }
    }

    static async getNextBatchForScan(req, res) {
        try {
            const tableParam = req.query.table || 'fs_news';
            const offset = parseInt(req.query.offset) || 0;
            const limit = 10;
            
            // Get 10 articles (passing null for category to get all)
            const { rows, table, totalCount } = await ArticleModel.getArticlesByCategory(tableParam, null, limit, offset);
            
            const articles = rows.map(row => {
                const url = getArticleUrl(row, table);
                const editUrl = getEditUrl(row, table);
                const avatarUrl = row.image ? `https://suachualaptop24h.com/${row.image.replace(/^\/+/, '')}` : null;
                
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
                    allImages.push({ url: avatarUrl, type: 'avatar' });
                }
                
                const seen = new Set(avatarUrl ? [avatarUrl] : []);
                for (const src of contentImages) {
                    const finalSrc = src.startsWith('/') ? `https://suachualaptop24h.com${src}` : src;
                    if (!seen.has(finalSrc)) {
                        seen.add(finalSrc);
                        allImages.push({ url: finalSrc, type: 'content' });
                    }
                }
                
                return {
                    id: row.id,
                    title: row.title,
                    url: url,
                    editUrl: editUrl,
                    images: allImages
                };
            });
            
            res.json({
                success: true,
                totalCount,
                articles
            });
        } catch (error) {
            console.error('Error in getNextBatchForScan:', error);
            res.status(500).json({ success: false, message: error.message });
        }
    }
}

module.exports = ListController;
