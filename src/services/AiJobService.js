const ArticleModel = require('../models/ArticleModel');
const { getActiveRuleSet } = require('../models/RuleSetModel');
const { isArticleIgnored, extractRawHtmlSnippets } = require('../utils/textHelper');
const GeminiService = require('./GeminiService');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

class AiJobService extends EventEmitter {
    constructor() {
        super();
        this.status = 'idle'; // 'idle', 'scanning', 'running', 'paused', 'completed'
        this.queue = [];
        this.totalCount = 0;
        this.processedCount = 0;
        this.successCount = 0;
        this.errorCount = 0;
        this.currentTable = 'fs_news';
        this.timeoutId = null;
        this.mode = 'ai'; // 'ai' or 'template'
    }

    async scanAndStart(table, ruleSet, mode = 'ai') {
        if (this.status === 'running' || this.status === 'scanning') return;
        
        this.status = 'scanning';
        this.mode = mode;
        this.currentTable = table;
        this.queue = [];
        this.totalCount = 0;
        this.processedCount = 0;
        this.successCount = 0;
        this.errorCount = 0;
        this.emit('progress');

        try {
            const fileName = this.mode === 'template' ? 'template_results.json' : 'ai_results.json';
            const jsonPath = path.join(__dirname, '../../keywords/', fileName);
            let processedSet = new Set();
            if (fs.existsSync(jsonPath)) {
                try {
                    const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
                    data.forEach(item => {
                        const key = `${item.articleId}_${item.field}_${item.tuKhoa}_${item.originalHtml}`;
                        processedSet.add(key);
                    });
                } catch(e) {
                    console.error("Error reading ai_results.json for filtering:", e);
                }
            }

            let currentOffset = 0;
            const chunkSize = 500;
            let skippedCount = 0;
            
            while (true) {
                const { rows } = await ArticleModel.getArticles(table, chunkSize, currentOffset);
                if (rows.length === 0) break;
                
                for (const row of rows) {
                    if (isArticleIgnored(row.title, ruleSet)) continue;
                    
                    if (row.content) {
                        const snips = extractRawHtmlSnippets(row.content, ruleSet);
                        snips.forEach(s => {
                            const key = `${row.id}_content_${s.tuKhoa}_${s.rawHtmlBlock}`;
                            if (!processedSet.has(key)) {
                                this.queue.push({ articleId: row.id, field: 'content', ...s });
                            } else {
                                skippedCount++;
                            }
                        });
                    }
                    if (row.summary) {
                        const snips = extractRawHtmlSnippets(row.summary, ruleSet);
                        snips.forEach(s => {
                            const key = `${row.id}_summary_${s.tuKhoa}_${s.rawHtmlBlock}`;
                            if (!processedSet.has(key)) {
                                this.queue.push({ articleId: row.id, field: 'summary', ...s });
                            } else {
                                skippedCount++;
                            }
                        });
                    }
                    if (row.title) {
                        const snips = extractRawHtmlSnippets(row.title, ruleSet);
                        snips.forEach(s => {
                            const key = `${row.id}_title_${s.tuKhoa}_${s.rawHtmlBlock}`;
                            if (!processedSet.has(key)) {
                                this.queue.push({ articleId: row.id, field: 'title', ...s });
                            } else {
                                skippedCount++;
                            }
                        });
                    }
                }
                currentOffset += chunkSize;
            }

            this.totalCount = this.queue.length + skippedCount;
            this.processedCount = skippedCount;
            this.successCount = skippedCount;
            
            this.status = this.queue.length > 0 ? 'running' : 'completed';
            this.emit('progress');
            
            if (this.status === 'running') {
                this.processNext();
            }
        } catch (err) {
            console.error("Scan error:", err);
            this.status = 'idle';
            this.emit('progress');
        }
    }

    stop() {
        if (this.status === 'running') {
            this.status = 'paused';
            if (this.timeoutId) {
                clearTimeout(this.timeoutId);
                this.timeoutId = null;
            }
            this.emit('progress');
        }
    }

    resume() {
        if (this.status === 'paused' && this.queue.length > 0) {
            this.status = 'running';
            this.emit('progress');
            this.processNext();
        }
    }

    async processNext() {
        if (this.status !== 'running') return;
        if (this.queue.length === 0) {
            this.status = 'completed';
            this.emit('progress');
            return;
        }

        const task = this.queue.shift();
        
        console.log(`\n[AiJobService] Processing articleId: ${task.articleId} (Field: ${task.field})`);
        console.log(`[AiJobService] - Keyword: "${task.tuKhoa}" => "${task.thayThe}"`);
        
        try {
            let aiRewrittenHtml;
            if (this.mode === 'template') {
                const { replaceAllInHTML, escapeRegExp } = require('../utils/textHelper');
                const escapedKeyword = escapeRegExp(task.tuKhoa.trim().toLowerCase());
                const plainMegaRegex = new RegExp(escapedKeyword, 'gi');
                const rulesMap = {
                    [task.tuKhoa.trim().toLowerCase()]: task.thayThe
                };
                aiRewrittenHtml = replaceAllInHTML(task.rawHtmlBlock, plainMegaRegex, rulesMap);
                
                this.saveResult(task, aiRewrittenHtml);
                this.successCount++;
                this.processedCount++;
                
                this.emit('progress');
                this.timeoutId = setTimeout(() => {
                    this.processNext();
                }, 10);
                return;
            } else {
                aiRewrittenHtml = await GeminiService.rewriteHtmlBlock(task.rawHtmlBlock, task.tuKhoa, task.thayThe);
                this.saveResult(task, aiRewrittenHtml);
                this.successCount++;
                this.processedCount++;
            }
        } catch (err) {
            console.error(`AI Job Error for Article ${task.articleId}:`, err.message);
            
            let waitTime = 0;
            if (err.message.includes('Quota exceeded') || err.message.includes('429') || err.message.includes('RESOURCE_EXHAUSTED')) {
                const retryMatch = err.message.match(/retry in ([\d\.]+)s/i);
                const retryDelayMatch = err.message.match(/"retryDelay":"(\d+)s"/);
                
                if (retryMatch) {
                    waitTime = Math.ceil(parseFloat(retryMatch[1])) * 1000;
                } else if (retryDelayMatch) {
                    waitTime = parseInt(retryDelayMatch[1]) * 1000;
                } else {
                    waitTime = 60000; // default wait 1 minute
                }
            }

            if (waitTime > 0) {
                console.log(`[AiJobService] Rate limit hit! Waiting for ${waitTime / 1000} seconds before retrying...`);
                this.status = `waiting_limit`;
                this.emit('progress');
                
                this.queue.unshift(task);
                
                const exactWaitMs = waitTime + 10000;
                console.log(`[AiJobService] Sleeping for ${exactWaitMs} ms...`);
                
                // Explicitly await to block the execution thread
                await new Promise(resolve => {
                    this.timeoutId = setTimeout(resolve, exactWaitMs);
                });
                
                this.status = 'running';
                this.processNext();
                return; // Stop current execution
            } else {
                this.errorCount++;
                this.processedCount++;
            }
        }

        this.emit('progress');

        console.log(`[AiJobService] Successfully processed task. Waiting 6 seconds before next request...`);
        // Delay 6 seconds to comply with 10 requests / minute
        this.timeoutId = setTimeout(() => {
            this.processNext();
        }, 6000);
    }

    saveResult(task, aiHtml) {
        try {
            const fileName = this.mode === 'template' ? 'template_results.json' : 'ai_results.json';
            const jsonPath = path.join(__dirname, '../../keywords/', fileName);
            let data = [];
            if (fs.existsSync(jsonPath)) {
                data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
            }

            data.push({
                articleId: task.articleId,
                field: task.field,
                tuKhoa: task.tuKhoa,
                thayThe: task.thayThe,
                originalHtml: task.rawHtmlBlock,
                newHtml: aiHtml,
                timestamp: new Date().toISOString()
            });

            fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2), 'utf8');
        } catch(e) {
            console.error("Error saving to ai_results.json", e);
        }
    }

    getStatus() {
        return {
            status: this.status,
            table: this.currentTable,
            total: this.totalCount,
            processed: this.processedCount,
            success: this.successCount,
            error: this.errorCount,
            progressPercent: this.totalCount > 0 ? Math.round((this.processedCount / this.totalCount) * 100) : 0
        };
    }
}

module.exports = new AiJobService();
