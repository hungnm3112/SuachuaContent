const ArticleModel = require('../models/ArticleModel');
const { getActiveRuleSet } = require('../models/RuleSetModel');
const { highlightText, extractMatchSnippets, isArticleIgnored } = require('../utils/textHelper');
const { getArticleUrl, getEditUrl, getCreatedDate, getTableConfig } = require('../utils/linkHelper');

class ScanController {
    static async getIndex(req, res) {
        try {
            const { table } = getTableConfig(req.query.table);
            res.render('index', {
                currentTable: table,
                currentKeywordSet: req.query.keywordSet || '1'
            });
        } catch (error) {
            console.error('Error in ScanController.getIndex:', error);
            res.status(500).send('Đã xảy ra lỗi: ' + error.message);
        }
    }

    static async streamScan(req, res) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();

        let isAborted = false;
        req.on('close', () => {
            isAborted = true;
        });

        const sendEvent = (event, data) => {
            if (!isAborted && !res.writableEnded) {
                res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
            }
        };

        const startTime = Date.now();

        try {
            const ruleSet = getActiveRuleSet(req);
            const { table } = getTableConfig(req.query.table);

            let total = req.query.total ? parseInt(req.query.total, 10) : null;
            if (!total || Number.isNaN(total)) {
                const countRes = await ArticleModel.countArticles(table);
                total = countRes.total;
            }

            let lastId = req.query.lastId ? parseInt(req.query.lastId, 10) : null;
            if (Number.isNaN(lastId)) lastId = null;

            let scanned = req.query.scanned ? parseInt(req.query.scanned, 10) : 0;
            if (Number.isNaN(scanned)) scanned = 0;

            sendEvent('start', {
                total,
                scanned,
                rulesCount: ruleSet.replaceRules ? ruleSet.replaceRules.length : 0
            });

            if (!ruleSet.replaceRules || ruleSet.replaceRules.length === 0) {
                sendEvent('done', {
                    scanned: total,
                    total,
                    elapsedMs: Date.now() - startTime,
                    emptyRules: true
                });
                return res.end();
            }

            const BATCH_SIZE = 200;
            let pendingBatchPromise = ArticleModel.getArticlesBatchByCursor(table, lastId, BATCH_SIZE);

            while (!isAborted && pendingBatchPromise) {
                const { rows } = await pendingBatchPromise;
                if (isAborted || rows.length === 0) {
                    break;
                }

                // Tải trước (prefetch) lô tiếp theo trên mạng trong lúc CPU đang dò Regex lô hiện tại
                const nextCursorId = rows[rows.length - 1].id;
                if (!isAborted && rows.length === BATCH_SIZE) {
                    pendingBatchPromise = ArticleModel.getArticlesBatchByCursor(table, nextCursorId, BATCH_SIZE);
                    pendingBatchPromise.catch(() => {});
                } else {
                    pendingBatchPromise = null;
                }

                const batchErrors = [];
                let batchContexts = 0;

                for (const row of rows) {
                    lastId = row.id;
                    scanned++;

                    if (isArticleIgnored(row.title, ruleSet)) continue;

                    const titleSnippets = extractMatchSnippets(row.title, ruleSet);
                    const summarySnippets = extractMatchSnippets(row.summary, ruleSet);
                    const contentSnippets = extractMatchSnippets(row.content, ruleSet);
                    const contextCount = titleSnippets.length + summarySnippets.length + contentSnippets.length;

                    if (contextCount > 0) {
                        batchContexts += contextCount;
                        batchErrors.push({
                            id: row.id,
                            url: getArticleUrl(row, table),
                            editUrl: getEditUrl(row, table),
                            title_html: titleSnippets.length > 0 ? highlightText(row.title || '', ruleSet) : (row.title || ''),
                            title_snippets: titleSnippets,
                            summary_snippets: summarySnippets,
                            content_snippets: contentSnippets,
                            context_count: contextCount,
                            created_date: getCreatedDate(row)
                        });
                    }
                }

                if (isAborted) break;

                if (batchErrors.length > 0) {
                    sendEvent('error_found', {
                        articles: batchErrors,
                        batchContexts
                    });
                }

                const lastRow = rows[rows.length - 1];
                sendEvent('progress', {
                    scanned,
                    total: Math.max(total, scanned),
                    lastId,
                    currentArticleId: lastRow.id,
                    currentTitle: lastRow.title || '',
                    elapsedMs: Date.now() - startTime
                });

                // Nhường Event Loop giữa các lô để server luôn phản hồi mượt
                await new Promise(resolve => setImmediate(resolve));
            }

            if (!isAborted) {
                sendEvent('done', {
                    scanned,
                    total: Math.max(total, scanned),
                    elapsedMs: Date.now() - startTime
                });
                res.end();
            }
        } catch (error) {
            console.error('Error in ScanController.streamScan:', error);
            sendEvent('scan_error', { message: error.message });
            if (!res.writableEnded) {
                res.end();
            }
        }
    }

    static async getScanStats(req, res) {
        try {
            const { table } = getTableConfig(req.query.table);
            const ruleSet = getActiveRuleSet(req);

            let totalArticlesWithError = 0;
            let totalContextsToFix = 0;
            let articleIds = [];
            let lastId = null;

            while (true) {
                const { rows } = await ArticleModel.getArticlesBatchByCursor(table, lastId, 200);
                if (rows.length === 0) break;

                for (const row of rows) {
                    lastId = row.id;
                    if (isArticleIgnored(row.title, ruleSet)) continue;

                    const count =
                        extractMatchSnippets(row.title, ruleSet).length +
                        extractMatchSnippets(row.summary, ruleSet).length +
                        extractMatchSnippets(row.content, ruleSet).length;

                    if (count > 0) {
                        totalArticlesWithError++;
                        totalContextsToFix += count;
                        articleIds.push(row.id);
                    }
                }
                await new Promise(resolve => setImmediate(resolve));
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
