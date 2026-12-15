const fs = require('fs');
const path = require('path');
const he = require('he');
const { reloadRules, reloadAddressRules, getActiveRuleSet } = require('../models/RuleSetModel');
const ImageModel = require('../models/ImageModel');
const ArticleModel = require('../models/ArticleModel');
const { getArticleUrl, getEditUrl, getTableConfig } = require('../utils/linkHelper');
const { escapeRegExp, getIgnoredRanges, isRangeIgnored, isArticleIgnored } = require('../utils/textHelper');

const contentKeywordsPath = path.join(__dirname, '../../keywords/keywords-content.json');
const addressKeywordsPath = path.join(__dirname, '../../keywords/keywords-address.json');

class KeywordController {
    static async getAllKeywords(req, res) {
        try {
            const tableParam = req.query.table || 'fs_news';
            const source = req.query.source || 'image';

            const data = JSON.parse(fs.readFileSync(contentKeywordsPath, 'utf8'));

            if (source === 'content') {
                let rawAddr = { locations: {}, whitelist: [] };
                try {
                    rawAddr = JSON.parse(fs.readFileSync(addressKeywordsPath, 'utf8'));
                } catch (_) {}

                const locationsObj = (rawAddr && typeof rawAddr.locations === 'object' && !Array.isArray(rawAddr.locations))
                    ? rawAddr.locations
                    : {};
                const locationPairs = Object.entries(locationsObj).map(([tuKhoa, thayThe]) => ({
                    tuKhoa,
                    thayThe: thayThe || ''
                }));
                const addressData = {
                    locations: locationPairs,
                    whitelist: Array.isArray(rawAddr.whitelist) ? rawAddr.whitelist : []
                };

                return res.json({
                    success: true,
                    data,
                    addressData,
                    counts: {}
                });
            }

            // Mặc định cho trang Quét ảnh (giữ nguyên tương thích 100%)
            const allKeywords = [];
            if (data.group1) allKeywords.push(...data.group1);
            if (data.group2a) allKeywords.push(...data.group2a);
            if (data.group2b) allKeywords.push(...data.group2b);
            if (data.whitelist) allKeywords.push(...data.whitelist);

            const counts = await ImageModel.getBulkKeywordStats(allKeywords, tableParam);
            res.json({ success: true, data, counts });
        } catch (error) {
            console.error('Lỗi khi đọc keywords:', error);
            res.status(500).json({ success: false, message: 'Lỗi khi đọc keywords: ' + error.message });
        }
    }

    static async saveKeywords(req, res) {
        try {
            const { data, setType } = req.body;
            if (!data || typeof data !== 'object') {
                return res.status(400).json({ success: false, message: 'Dữ liệu không hợp lệ' });
            }

            const cleanArray = (arr) => {
                if (!Array.isArray(arr)) return [];
                const seen = new Set();
                const out = [];
                for (const item of arr) {
                    const kw = typeof item === 'string' ? item.trim() : '';
                    if (kw && !seen.has(kw.toLowerCase())) {
                        seen.add(kw.toLowerCase());
                        out.push(kw);
                    }
                }
                return out;
            };

            if (setType === '2') {
                const locationsMap = {};
                if (Array.isArray(data.locations)) {
                    for (const pair of data.locations) {
                        if (!pair) continue;
                        const k = String(pair.tuKhoa || '').trim();
                        const v = String(pair.thayThe || '').trim();
                        if (k) {
                            locationsMap[k] = v;
                        }
                    }
                } else if (data.locations && typeof data.locations === 'object') {
                    for (const [k, v] of Object.entries(data.locations)) {
                        const cleanK = String(k).trim();
                        if (cleanK) locationsMap[cleanK] = String(v || '').trim();
                    }
                }

                const newAddressJson = {
                    locations: locationsMap,
                    whitelist: cleanArray(data.whitelist)
                };

                fs.writeFileSync(addressKeywordsPath, JSON.stringify(newAddressJson, null, 2), 'utf8');
                reloadAddressRules();

                const locationPairs = Object.entries(locationsMap).map(([tuKhoa, thayThe]) => ({ tuKhoa, thayThe }));
                return res.json({
                    success: true,
                    message: 'Lưu bộ từ khóa địa chỉ thành công',
                    addressData: {
                        locations: locationPairs,
                        whitelist: newAddressJson.whitelist
                    }
                });
            }

            const newData = {
                group1: cleanArray(data.group1),
                group2a: cleanArray(data.group2a),
                group2b: cleanArray(data.group2b),
                whitelist: cleanArray(data.whitelist)
            };

            fs.writeFileSync(contentKeywordsPath, JSON.stringify(newData, null, 2), 'utf8');
            reloadRules();

            res.json({ success: true, message: 'Lưu bộ từ khóa thành công', data: newData });
        } catch (error) {
            console.error('Lỗi khi lưu keywords:', error);
            res.status(500).json({ success: false, message: 'Lỗi khi lưu keywords: ' + error.message });
        }
    }

    static async getKeywordStats(req, res) {
        try {
            const { keyword, table } = req.query;
            const tableParam = table || 'fs_news';
            if (!keyword) {
                return res.status(400).json({ success: false, message: 'Thiếu keyword' });
            }

            const stats = await ImageModel.getKeywordStats(keyword, tableParam);
            res.json({ success: true, keyword, stats });
        } catch (error) {
            console.error('Lỗi khi lấy thống kê từ khóa:', error);
            res.status(500).json({ success: false, message: 'Lỗi khi lấy thống kê: ' + error.message });
        }
    }

    static async getContentKeywordStats(req, res) {
        try {
            const { keyword, table, isWhitelist } = req.query;
            if (!keyword || !String(keyword).trim()) {
                return res.status(400).json({ success: false, message: 'Thiếu keyword' });
            }

            const kwTrimmed = String(keyword).trim();
            const { table: validTable } = getTableConfig(table);
            const ruleSet = getActiveRuleSet(req);
            const checkWhitelistExclusion = isWhitelist !== '1';

            const pattern = escapeRegExp(kwTrimmed).replace(/\s+/g, '\\s+');
            const kwRegex = new RegExp(`(?<=^|[\\s.,!?;:"'\\(\\[\\{>\\-])(?:${pattern})(?=[\\s.,!?;:"'\\)\\]\\}<\\-]|$)`, 'gi');

            const stats = {
                total: 0,
                totalArticles: 0,
                categories: {}
            };

            let lastId = null;
            const BATCH_SIZE = 250;

            const countInHtml = (htmlText) => {
                if (!htmlText) return 0;
                const plainText = he.decode(htmlText.replace(/<[^>]*>?/gm, ' ')).replace(/\s+/g, ' ');
                kwRegex.lastIndex = 0;
                let ignoredRanges = null;
                let c = 0;
                let m;
                while ((m = kwRegex.exec(plainText)) !== null) {
                    if (checkWhitelistExclusion) {
                        if (ignoredRanges === null) {
                            ignoredRanges = getIgnoredRanges(plainText, ruleSet);
                        }
                        if (isRangeIgnored(m.index, m.index + m[0].length, ignoredRanges)) {
                            continue;
                        }
                    }
                    c++;
                }
                return c;
            };

            while (true) {
                const { rows } = await ArticleModel.getArticlesBatchByCursor(validTable, lastId, BATCH_SIZE);
                if (rows.length === 0) break;

                for (const row of rows) {
                    lastId = row.id;
                    if (isArticleIgnored(row.title, ruleSet)) continue;

                    const matchCount =
                        countInHtml(row.title) +
                        countInHtml(row.summary) +
                        countInHtml(row.content);

                    if (matchCount > 0) {
                        stats.total += matchCount;
                        stats.totalArticles++;

                        const cat = row.category_alias || 'khac';
                        if (!stats.categories[cat]) {
                            stats.categories[cat] = { count: 0, articles: [] };
                        }
                        stats.categories[cat].count += matchCount;
                        stats.categories[cat].articles.push({
                            article_id: row.id,
                            title: row.title || '(Không có tiêu đề)',
                            url: getArticleUrl(row, validTable),
                            editUrl: getEditUrl(row, validTable),
                            matchCount
                        });
                    }
                }

                await new Promise(resolve => setImmediate(resolve));
            }

            res.json({ success: true, keyword: kwTrimmed, stats });
        } catch (error) {
            console.error('Lỗi khi lấy thống kê từ khóa content:', error);
            res.status(500).json({ success: false, message: 'Lỗi khi lấy thống kê: ' + error.message });
        }
    }
}

module.exports = KeywordController;
