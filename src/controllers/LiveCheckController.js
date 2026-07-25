const axios = require('axios');
const https = require('https');
const cheerio = require('cheerio');
const ArticleModel = require('../models/ArticleModel');
const { getActiveRuleSet } = require('../models/RuleSetModel');
const { getArticleUrl, getCreatedDate, getTableConfig } = require('../utils/linkHelper');
const { extractMatchSnippets, highlightText, isArticleIgnored } = require('../utils/textHelper');

class LiveCheckController {
    static getIndex(req, res) {
        res.render('live-check', { 
            currentTable: req.query.table || 'fs_news',
            currentKeywordSet: req.query.keywordSet || '1'
        });
    }

    static async streamCheck(req, res) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();

        const sendEvent = (event, data) => {
            res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };

        try {
            const ruleSet = getActiveRuleSet(req);
            const { table } = getTableConfig(req.query.table);
            const { rows } = await ArticleModel.getAllArticles(req.query.table);

            const targetArticles = rows.map(row => {
                const url = getArticleUrl(row, table);
                return {
                    id: row.id,
                    url,
                    dbTitle: row.title,
                    created_date: getCreatedDate(row)
                };
            });

            sendEvent('start', { total: targetArticles.length });

            const agent = new https.Agent({ rejectUnauthorized: false });
            
            const CHUNK_SIZE = 30; // Quét 30 bài một lúc
            let processedCount = 0;
            let errorArticles = 0;

            for (let i = 0; i < targetArticles.length; i += CHUNK_SIZE) {
                const chunk = targetArticles.slice(i, i + CHUNK_SIZE);
                const promises = chunk.map(async (article) => {
                    try {
                        const response = await axios.get(article.url, { 
                            httpsAgent: agent,
                            timeout: 15000,
                            headers: {
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                            }
                        });
                        
                        const $ = cheerio.load(response.data);
                        
                        const titleHtml = $('h1').first().html() || $('.news-title').html() || $('title').html() || '';
                        if (isArticleIgnored(titleHtml, ruleSet) || isArticleIgnored(article.dbTitle, ruleSet)) return null;

                        const summaryHtml = $('.summary').html() || $('.news-summary').html() || $('meta[name="description"]').attr('content') || '';
                        const contentHtml = $('#content_detail').html() || $('.content_detail').html() || $('.news-content').html() || '';
                        
                        const titleSnippets = extractMatchSnippets(titleHtml, ruleSet);
                        const summarySnippets = extractMatchSnippets(summaryHtml, ruleSet);
                        const contentSnippets = extractMatchSnippets(contentHtml, ruleSet);
                        
                        if (titleSnippets.length > 0 || summarySnippets.length > 0 || contentSnippets.length > 0) {
                            return {
                                ...article,
                                title_html: highlightText(titleHtml, ruleSet) || highlightText(article.dbTitle, ruleSet) || article.dbTitle,
                                title_snippets: titleSnippets,
                                summary_snippets: summarySnippets,
                                content_snippets: contentSnippets
                            };
                        }
                        return null;
                    } catch (err) {
                        return null; 
                    }
                });
                
                const chunkResults = await Promise.all(promises);
                processedCount += chunk.length;
                
                const foundErrors = chunkResults.filter(Boolean);
                errorArticles += foundErrors.length;
                
                sendEvent('progress', { 
                    processed: processedCount, 
                    total: targetArticles.length,
                    currentUrl: chunk[0].url
                });
                
                if (foundErrors.length > 0) {
                    sendEvent('error_found', foundErrors);
                }
            }
            
            sendEvent('done', { totalProcessed: processedCount, totalErrors: errorArticles });
            res.end();
            
        } catch (error) {
            console.error('SSE Stream error:', error);
            sendEvent('error', { message: error.message });
            res.end();
        }
    }
}

module.exports = LiveCheckController;
