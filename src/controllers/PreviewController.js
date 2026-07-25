const he = require('he');
const { isArticleIgnored } = require('../utils/textHelper');
const ArticleModel = require('../models/ArticleModel');
const { getActiveRuleSet } = require('../models/RuleSetModel');
const { getArticleUrl, getCreatedDate, getTableConfig } = require('../utils/linkHelper');

class PreviewController {
    static async getPreview(req, res) {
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
                    if (!row.content && !row.title && !row.summary) continue;

                    let newTitle = row.title || '';
                    let newSummary = row.summary || '';
                    let newContent = row.content || '';
                    let isChanged = false;
                    let appliedRules = [];

                    for (const rule of ruleSet.replaceRules) {
                        const tuKhoaPlain = rule.tuKhoa;
                        const thayThePlain = rule.thayThe;
                        const tuKhoaEncoded = rule.tuKhoaEncoded;
                        const thayTheEncoded = rule.thayTheEncoded;

                        let ruleMatched = false;

                        const replaceOutsideHTML = (html, searchRegex, replacement) => {
                            if (!html) return html;
                            return html.split(/(<[^>]+>)/g).map(chunk => {
                                if (chunk.startsWith('<') && chunk.endsWith('>')) {
                                    return chunk;
                                }
                                return chunk.replace(searchRegex, replacement);
                            }).join('');
                        };

                        const createEntityTolerantRegex = (string) => {
                            let escaped = String(string).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                            let pattern = '';
                            for (const char of escaped) {
                                if (char.charCodeAt(0) > 127) {
                                    const dec = he.encode(char, {decimal: true});
                                    const named = he.encode(char, {useNamedReferences: true});
                                    const opts = [char];
                                    if (dec !== char) opts.push(dec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
                                    if (named !== dec && named !== char) opts.push(named.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
                                    pattern += `(?:${opts.join('|')})`;
                                } else {
                                    if (char === ' ') pattern += '(?:\\s|&nbsp;)+';
                                    else pattern += char;
                                }
                            }
                            return new RegExp(pattern, 'gi');
                        };

                        const checkAndReplace = (sourceStr) => {
                            let res = sourceStr;
                            let changed = false;
                            
                            const regexPlain = createEntityTolerantRegex(tuKhoaPlain);
                            let newRes = replaceOutsideHTML(res, regexPlain, String(thayThePlain));
                            if (newRes !== res) {
                                res = newRes;
                                changed = true;
                                ruleMatched = true;
                            }
                            
                            return { res, changed };
                        };

                        const tRes = checkAndReplace(newTitle);
                        if (tRes.changed) newTitle = tRes.res;

                        const sRes = checkAndReplace(newSummary);
                        if (sRes.changed) newSummary = sRes.res;

                        const cRes = checkAndReplace(newContent);
                        if (cRes.changed) newContent = cRes.res;
                        
                        if (ruleMatched) {
                            isChanged = true;
                            appliedRules.push({ tuKhoa: tuKhoaPlain, thayThe: thayThePlain });
                        }
                    }

                    if (isChanged) {
                        const url = getArticleUrl(row, table);
                        
                        const extractSnippets = (originalHtml, appliedRules) => {
                            if (!originalHtml) return [];
                            
                            let modifiedHtml = originalHtml.replace(/<br\s*\/?>/gi, '\n')
                                                           .replace(/<\/?p[^>]*>/gi, '\n')
                                                           .replace(/<\/?div[^>]*>/gi, '\n');
                            let plainText = he.decode(modifiedHtml.replace(/<[^>]*>?/gm, ' '));
                            plainText = plainText.replace(/[ \t]+/g, ' ').replace(/\n\s*\n/g, '\n\n').trim();
                            
                            let snippets = [];
                            for (let rule of appliedRules) {
                                const tkPlain = rule.tuKhoa;
                                const ttPlain = rule.thayThe;
                                const tkEnc = he.encode(tkPlain, { decimal: true });
                                const ttEnc = he.encode(ttPlain, { decimal: true });
                                
                                const extractForTerm = (searchStr, replaceStr) => {
                                    let idx = plainText.indexOf(searchStr);
                                    let attempts = 0;
                                    let searchIdx = 0;
                                    while(idx !== -1 && attempts < 5) {
                                        attempts++;
                                        let start = Math.max(0, idx - 150);
                                        let end = Math.min(plainText.length, idx + searchStr.length + 150);
                                        let snippetOld = plainText.substring(start, end);
                                        
                                        const escapeHtml = (unsafe) => unsafe.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;").replace(/\n/g, '<br>');
                                        
                                        let safeSnippetOld = escapeHtml(snippetOld);
                                        let safeSearchStr = escapeHtml(searchStr);
                                        let safeReplaceStr = escapeHtml(replaceStr);
                                        
                                        let highlightedOld = safeSnippetOld.split(safeSearchStr).join(`<mark class="old-kw">${safeSearchStr}</mark>`);
                                        let highlightedNew = safeSnippetOld.split(safeSearchStr).join(`<mark class="new-kw">${safeReplaceStr}</mark>`);
                                        
                                        snippets.push({
                                            rule: { tuKhoa: tkPlain, thayThe: ttPlain },
                                            oldHtml: highlightedOld,
                                            newHtml: highlightedNew
                                        });
                                        
                                        searchIdx = idx + searchStr.length;
                                        idx = plainText.indexOf(searchStr, searchIdx);
                                    }
                                };
                                
                                extractForTerm(tkPlain, ttPlain);
                                if (tkEnc !== tkPlain) {
                                    extractForTerm(tkEnc, ttEnc);
                                }
                            }
                            return snippets;
                        };

                        const escapeAndHighlight = (originalText, newText, appliedRules) => {
                            if (originalText === newText) return null;
                            const escapeHtml = (unsafe) => unsafe.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
                            let safeOld = escapeHtml(originalText);
                            let safeNew = escapeHtml(newText);
                            
                            appliedRules.forEach(rule => {
                                const tk = escapeHtml(rule.tuKhoa);
                                const tt = escapeHtml(rule.thayThe);
                                const tkEnc = escapeHtml(he.encode(rule.tuKhoa, { decimal: true }));
                                const ttEnc = escapeHtml(he.encode(rule.thayThe, { decimal: true }));
                                
                                safeOld = safeOld.split(tk).join(`<mark class="old-kw">${tk}</mark>`);
                                safeNew = safeNew.split(tt).join(`<mark class="new-kw">${tt}</mark>`);
                                if (tk !== tkEnc) {
                                    safeOld = safeOld.split(tkEnc).join(`<mark class="old-kw">${tkEnc}</mark>`);
                                    safeNew = safeNew.split(ttEnc).join(`<mark class="new-kw">${ttEnc}</mark>`);
                                }
                            });
                            
                            return { oldHtml: safeOld, newHtml: safeNew };
                        };

                        validArticles.push({
                            id: row.id,
                            url,
                            created_date: getCreatedDate(row),
                            appliedRules,
                            titleChanges: escapeAndHighlight(row.title || '', newTitle, appliedRules),
                            summaryChanges: escapeAndHighlight(row.summary || '', newSummary, appliedRules),
                            contentSnippets: extractSnippets(row.content || '', appliedRules)
                        });
                        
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
            
            res.render('preview', {
                articles: paginatedRows,
                currentPage: page,
                hasNextPage: hasMore,
                currentTable: table,
                currentKeywordSet: req.query.keywordSet || '1'
            });
            
        } catch (error) {
            console.error('Error in PreviewController:', error);
            res.status(500).send('Đã xảy ra lỗi: ' + error.message);
        }
    }
}

module.exports = PreviewController;
