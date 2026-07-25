const ArticleModel = require('../models/ArticleModel');
const { ruleSet2 } = require('../models/RuleSetModel');
const { textMatchesKeywords, isArticleIgnored, extractRawHtmlSnippets, extractMatchSnippets, highlightText } = require('../utils/textHelper');
const { getArticleUrl, getTableConfig } = require('../utils/linkHelper');
const GeminiService = require('../services/GeminiService');
const AiJobService = require('../services/AiJobService');
const fs = require('fs');
const path = require('path');

class AiController {
    static async getPreview(req, res) {
        try {
            const source = req.query.source || 'ai';
            const fileName = source === 'template' ? 'template_results.json' : 'ai_results.json';
            const jsonPath = path.join(__dirname, '../../keywords/', fileName);
            let results = [];
            if (fs.existsSync(jsonPath)) {
                results = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
            }
            
            const { table } = getTableConfig(req.query.table);
            const { getArticleUrl, getEditUrl } = require('../utils/linkHelper');
            
            if (results.length > 0) {
                const articleIds = [...new Set(results.map(r => r.articleId))];
                if (articleIds.length > 0) {
                    const pool = require('../config/database');
                    const [rows] = await pool.query(`SELECT id, title, alias, category_alias FROM ${table} WHERE id IN (?)`, [articleIds]);
                    const articleMap = {};
                    rows.forEach(r => articleMap[r.id] = r);
                    
                    results.forEach(r => {
                        const row = articleMap[r.articleId];
                        if (row) {
                            r.title = row.title;
                            r.viewUrl = getArticleUrl(row, table);
                            r.editUrl = getEditUrl(row, table);
                        }
                    });
                }
            }
            
            const { createEntityTolerantPatternString, replaceAllInHTML, escapeRegExp } = require('../utils/textHelper');
            res.render('ai-preview', {
                results: results,
                currentTable: table,
                currentSource: source,
                createEntityTolerantPatternString,
                replaceAllInHTML,
                escapeRegExp
            });
        } catch (err) {
            console.error("AI Preview Error:", err);
            res.status(500).send("Lỗi Server: " + err.message);
        }
    }

    static async postGenerate(req, res) {
        try {
            const { rawHtmlBlock, tuKhoa, thayThe } = req.body;
            if (!rawHtmlBlock || !tuKhoa || !thayThe) {
                return res.status(400).json({ error: "Missing required fields" });
            }

            const aiRewrittenHtml = await GeminiService.rewriteHtmlBlock(rawHtmlBlock, tuKhoa, thayThe);
            res.json({ success: true, aiHtml: aiRewrittenHtml });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    static async postSave(req, res) {
        try {
            const { articleId, field, originalHtml, newHtml, tuKhoa, thayThe } = req.body;
            
            const jsonPath = path.join(__dirname, '../../keywords/ai_results.json');
            let data = [];
            if (fs.existsSync(jsonPath)) {
                data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
            }

            data.push({
                articleId,
                field,
                tuKhoa,
                thayThe,
                originalHtml,
                newHtml,
                timestamp: new Date().toISOString()
            });

            fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2), 'utf8');
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    static async startAuto(req, res) {
        try {
            const table = req.body.table || 'fs_news';
            const mode = req.body.mode || 'ai';
            const ruleSet = ruleSet2;
            
            AiJobService.scanAndStart(table, ruleSet, mode);
            res.json({ success: true, status: AiJobService.getStatus() });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    }

    static async applyToDatabase(req, res) {
        try {
            const { table, source } = req.body;
            const fileName = source === 'template' ? 'template_results.json' : 'ai_results.json';
            const jsonPath = path.join(__dirname, '../../keywords/', fileName);
            
            if (!fs.existsSync(jsonPath)) {
                return res.json({ success: false, error: 'File kết quả không tồn tại.' });
            }

            const results = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
            if (results.length === 0) {
                return res.json({ success: false, error: 'Không có dữ liệu để lưu.' });
            }

            // Group by articleId and field
            const updates = {};
            for (const item of results) {
                const key = `${item.articleId}_${item.field}`;
                if (!updates[key]) {
                    updates[key] = {
                        articleId: item.articleId,
                        field: item.field,
                        replacements: []
                    };
                }
                updates[key].replacements.push(item);
            }

            const { table: tableName } = getTableConfig(table);
            const pool = require('../config/database');
            let successCount = 0;

            for (const key in updates) {
                const updateGroup = updates[key];
                
                const [rows] = await pool.query(`SELECT ${updateGroup.field} FROM ${tableName} WHERE id = ?`, [updateGroup.articleId]);
                if (rows.length === 0) continue;
                
                let currentContent = rows[0][updateGroup.field];
                if (!currentContent) continue;

                const { createEntityTolerantPatternString } = require('../utils/textHelper');
                let modifiedContent = currentContent;
                // Apply all replacements for this article/field using split-join for literal global replacement
                for (const item of updateGroup.replacements) {
                    if (modifiedContent.includes(item.originalHtml)) {
                        modifiedContent = modifiedContent.split(item.originalHtml).join(item.newHtml);
                    } else {
                        // Fallback cho trường hợp bị overlap block (originalHtml đã bị sửa bởi replacement trước đó)
                        const pattern = createEntityTolerantPatternString(item.tuKhoa);
                        const regex = new RegExp(pattern, 'g');
                        modifiedContent = modifiedContent.replace(regex, item.thayThe);
                    }
                }

                if (modifiedContent !== currentContent) {
                    await ArticleModel.updateArticleField(tableName, updateGroup.articleId, updateGroup.field, modifiedContent);
                    successCount++;
                }
            }

            res.json({ success: true, message: `Đã lưu thành công ${successCount} trường dữ liệu vào CSDL.` });
        } catch (err) {
            console.error("Apply to DB Error:", err);
            res.status(500).json({ success: false, error: err.message });
        }
    }

    static stopAuto(req, res) {
        AiJobService.stop();
        res.json({ success: true, status: 'stopped' });
    }
    
    static resumeAuto(req, res) {
        AiJobService.resume();
        res.json({ success: true, status: 'resumed' });
    }

    static progressStream(req, res) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();

        const sendProgress = () => {
            const data = AiJobService.getStatus();
            res.write(`data: ${JSON.stringify(data)}\n\n`);
        };

        sendProgress();
        AiJobService.on('progress', sendProgress);

        req.on('close', () => {
            AiJobService.removeListener('progress', sendProgress);
        });
    }
}

module.exports = AiController;
