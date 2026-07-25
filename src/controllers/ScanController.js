const ArticleModel = require('../models/ArticleModel');
const { getActiveRuleSet } = require('../models/RuleSetModel');
const { textMatchesKeywords, highlightText, extractMatchSnippets, isArticleIgnored } = require('../utils/textHelper');
const { getArticleUrl, getCreatedDate, getTableConfig } = require('../utils/linkHelper');
const pool = require('../config/database');

class ScanController {
    static async getIndex(req, res) {
        try {
            const page = parseInt(req.query.page) || 1;
            const limit = 10;
            const requiredValidCount = page * limit;
            
            const ruleSet = getActiveRuleSet(req);
            
            let validArticles = [];
            let currentOffset = 0;
            const chunkSize = 200;
            let hasMore = false;
            
            while (validArticles.length <= requiredValidCount) {
                const { rows, table } = await ArticleModel.getArticles(req.query.table, chunkSize, currentOffset);
                if (rows.length === 0) {
                    break;
                }
                
                for (const row of rows) {
                    if (isArticleIgnored(row.title, ruleSet)) continue;

                    if (textMatchesKeywords(row.title, ruleSet) || 
                        textMatchesKeywords(row.summary, ruleSet) || 
                        textMatchesKeywords(row.content, ruleSet)) {
                        validArticles.push(row);
                        if (validArticles.length > requiredValidCount) {
                            break;
                        }
                    }
                }
                
                currentOffset += chunkSize;
            }
            
            if (validArticles.length > requiredValidCount) {
                hasMore = true;
            }
            
            const startIndex = (page - 1) * limit;
            const paginatedRows = validArticles.slice(startIndex, startIndex + limit);
            
            const { table } = getTableConfig(req.query.table);
            const articles = paginatedRows.map(row => {
                const title_html = highlightText(row.title, ruleSet);
                const url = getArticleUrl(row, table);
                
                return {
                    id: row.id,
                    url,
                    title_html,
                    summary_snippets: extractMatchSnippets(row.summary, ruleSet),
                    content_snippets: extractMatchSnippets(row.content, ruleSet),
                    created_date: getCreatedDate(row)
                };
            });
            
            res.render('index', {
                articles,
                currentPage: page,
                hasNextPage: hasMore,
                totalRecords: "Đang tải (Chế độ Chunking)",
                currentTable: table,
                currentKeywordSet: req.query.keywordSet || '1'
            });
            
        } catch (error) {
            console.error('Error in ScanController.getIndex:', error);
            res.status(500).send('Đã xảy ra lỗi: ' + error.message);
        }
    }

    static async getScanStats(req, res) {
        try {
            const { rows } = await ArticleModel.getAllArticles(req.query.table);
            const ruleSet = getActiveRuleSet(req);

            let totalArticlesWithError = 0;
            let totalContextsToFix = 0;
            let articleIds = [];

            for (const row of rows) {
                if (isArticleIgnored(row.title, ruleSet)) continue;

                const hasErrorInTitle = textMatchesKeywords(row.title, ruleSet);
                const hasErrorInSummary = textMatchesKeywords(row.summary, ruleSet);
                const hasErrorInContent = textMatchesKeywords(row.content, ruleSet);

                if (hasErrorInTitle || hasErrorInSummary || hasErrorInContent) {
                    totalArticlesWithError++;
                    articleIds.push(row.id);

                    const snippetsSum = extractMatchSnippets(row.summary, ruleSet).length;
                    const snippetsCon = extractMatchSnippets(row.content, ruleSet).length;
                    const snippetsTit = extractMatchSnippets(row.title, ruleSet).length;
                    
                    totalContextsToFix += (snippetsSum + snippetsCon + snippetsTit);
                }
            }

            res.json({
                totalArticlesWithError,
                totalContextsToFix,
                articleIds
            });
        } catch (error) {
            console.error('Error scanning stats:', error);
            res.status(500).json({ error: error.message });
        }
    }
}

module.exports = ScanController;
