const ImageModel = require('../models/ImageModel');
const ArticleModel = require('../models/ArticleModel');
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
            const selectedCategory = req.query.category || ''; // Get selected category
            
            const stats = await ImageModel.getStats(tableParam);
            const ruleSet = getActiveRuleSet(req);
            
            // Lấy danh mục để render
            const categories = await ArticleModel.getCategories(tableParam);
            
            // Tìm tất cả các category_alias của category con/cháu nếu có selectedCategory
            let categoryAliases = [];
            if (selectedCategory) {
                categoryAliases.push(selectedCategory);
                // Đệ quy lấy con cháu
                const findChildrenAliases = (cats, targetAlias) => {
                    let targetCat = null;
                    const search = (list) => {
                        for (const cat of list) {
                            if (cat.category_alias === targetAlias) {
                                targetCat = cat;
                                return;
                            }
                            if (cat.children && cat.children.length > 0) {
                                search(cat.children);
                            }
                        }
                    };
                    search(cats);
                    
                    if (targetCat) {
                        const getAliases = (node) => {
                            if (node.children && node.children.length > 0) {
                                for (const child of node.children) {
                                    if (child.category_alias) {
                                        categoryAliases.push(child.category_alias);
                                        getAliases(child);
                                    }
                                }
                            }
                        };
                        getAliases(targetCat);
                    }
                };
                findChildrenAliases(categories, selectedCategory);
            }
            
            const { rows, totalCount } = await ImageModel.getResultsByFilter(tableParam, filterType, limit, offset, ruleSet, searchKeyword, categoryAliases);
            
            const totalPages = Math.ceil(totalCount / limit);
            
            const formattedRows = rows.map(row => {
                const rowForLink = { ...row, id: row.article_id };
                const articleUrl = row.alias ? getArticleUrl(rowForLink, tableParam) : '#';
                const editUrl = row.article_id ? getEditUrl(rowForLink, tableParam) : '#';
                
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
                searchKeyword,
                categories,
                selectedCategory
            });
        } catch (error) {
            console.error('Error in ScanResultController.getIndex:', error);
            res.status(500).send('Đã xảy ra lỗi khi lấy dữ liệu quét ảnh');
        }
    }
}

module.exports = ScanResultController;
