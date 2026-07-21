const express = require('express');
const mysql = require('mysql2/promise');
const path = require('path');
const fs = require('fs');
const ExcelJS = require('exceljs');
const xlsx = require('xlsx');
const he = require('he');
const { chromium } = require('playwright');
const cheerio = require('cheerio');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'suachua_thang',
  port: process.env.DB_PORT || 3306
};

const keywordsData = JSON.parse(fs.readFileSync(path.join(__dirname, '../keywords.json'), 'utf8'));

// Load Excel rules for replacement preview
console.log("Loading Excel replace rules...");
const excelWorkbook = xlsx.readFile(path.join(__dirname, '../Lọc từ khóa _Nhất, Hàng Đầu_.xlsx'));
const excelSheet = excelWorkbook.Sheets['Thống kê từ khóa'];
const excelData = xlsx.utils.sheet_to_json(excelSheet, { header: 1 });
const replaceRules = [];
for (let i = 1; i < excelData.length; i++) {
    const row = excelData[i];
    if (!row || row.length < 5) continue;
    
    const tuKhoa = row[1];
    const thayThe = row[4] ? String(row[4]) : '';
    
    if (tuKhoa && thayThe && thayThe.trim().toUpperCase() !== 'BỎ QUA') {
        const tuKhoaStr = String(tuKhoa).trim();
        replaceRules.push({
            tuKhoa: tuKhoaStr,
            thayThe: thayThe.trim(),
            tuKhoaEncoded: he.encode(tuKhoaStr, { decimal: true }),
            thayTheEncoded: he.encode(thayThe.trim(), { decimal: true })
        });
    }
}
console.log(`Đã nạp ${replaceRules.length} luật thay thế hợp lệ.`);

const ignoreRules = [];
for (let i = 1; i < excelData.length; i++) {
    const row = excelData[i];
    if (!row || row.length < 5) continue;
    const tuKhoa = row[1];
    const thayThe = row[4] ? String(row[4]) : '';
    if (tuKhoa && thayThe.trim().toUpperCase() === 'BỎ QUA') {
        ignoreRules.push(String(tuKhoa).trim());
    }
}
console.log(`Đã nạp ${ignoreRules.length} luật BỎ QUA.`);

// Global rule compilation
const heLib = require('he');
const createEntityTolerantPatternString = (string) => {
    let escaped = String(string).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let pattern = '';
    for (const char of escaped) {
        if (char.charCodeAt(0) > 127) {
            const dec = heLib.encode(char, {decimal: true});
            const named = heLib.encode(char, {useNamedReferences: true});
            pattern += `(?:${char}|${escapeRegExp(dec)}|${escapeRegExp(named)})`;
        } else {
            pattern += char;
        }
    }
    return pattern;
};

const compiledRules = replaceRules.map(rule => ({
    tuKhoa: rule.tuKhoa,
    regex: new RegExp(createEntityTolerantPatternString(rule.tuKhoa), 'gi')
})).sort((a, b) => b.tuKhoa.length - a.tuKhoa.length);

console.log("Compiling ultra-fast plain-text mega regex for scanning...");
const plainKeywordsPattern = replaceRules
    .map(r => escapeRegExp(r.tuKhoa))
    .sort((a, b) => b.length - a.length)
    .join('|');
const plainMegaRegex = new RegExp(`(?<=^|[\\s.,!?;:"'\\(\\[\\{>\\-])(?:${plainKeywordsPattern})(?=[\\s.,!?;:"'\\)\\]\\}<\\-]|$)`, 'gi');
console.log("Plain regex compiled successfully.");
function getIgnoredRanges(text) {
    const ranges = [];
    if (!text) return ranges;
    for (const rule of ignoreRules) {
        const findRanges = (searchStr) => {
            let idx = text.indexOf(searchStr);
            while(idx !== -1) {
                ranges.push({ start: idx, end: idx + searchStr.length });
                idx = text.indexOf(searchStr, idx + searchStr.length);
            }
        };
        findRanges(rule);
        const encoded = he.encode(rule, { decimal: true });
        if (encoded !== rule) findRanges(encoded);
    }
    return ranges;
}

function isRangeIgnored(mStart, mEnd, ignoredRanges) {
    return ignoredRanges.some(r => Math.max(mStart, r.start) < Math.min(mEnd, r.end));
}

// Helper to escape regex
function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Check if text matches any of the Excel rules
function textMatchesKeywords(htmlText) {
    if (!htmlText) return false;
    const plainText = he.decode(htmlText.replace(/<[^>]*>?/gm, ' ')).replace(/\s+/g, ' ');
    plainMegaRegex.lastIndex = 0;
    return plainMegaRegex.test(plainText);
}

// Highlight text function
function highlightText(text) {
    if (!text) return '';
    let res = text;
    
    for (const rule of compiledRules) {
        rule.regex.lastIndex = 0;
        res = res.replace(rule.regex, (match) => {
            return `<span class="highlight">${match}</span>`;
        });
    }
    
    // Clean up nested spans if any
    res = res.replace(/<span class="highlight">(.*?)<span class="highlight">(.*?)<\/span>(.*?)<\/span>/g, '<span class="highlight">$1$2$3</span>');
    
    return res;
}

function extractMatchSnippets(htmlText) {
    if (!htmlText) return [];
    const plainText = he.decode(htmlText.replace(/<[^>]*>?/gm, ' ')).replace(/\s+/g, ' ');
    let snippets = [];
    let matchedRanges = []; // Lưu lại các vị trí đã match để chống trùng lặp
    
    plainMegaRegex.lastIndex = 0;
    let match;
    let attempts = 0;
    while ((match = plainMegaRegex.exec(plainText)) !== null && attempts++ < 100) {
        const matchText = match[0];
        const mStart = match.index;
        const mEnd = match.index + matchText.length;
        
        // Kiểm tra xem đoạn match này có bị trùng/chồng lấn với các match trước đó không
        let isOverlap = false;
        for (let r of matchedRanges) {
            if (Math.max(mStart, r.start) < Math.min(mEnd, r.end)) {
                isOverlap = true;
                break;
            }
        }
        if (isOverlap) continue; // Nếu đã bị match bởi từ khóa dài hơn trước đó thì bỏ qua
        
        matchedRanges.push({ start: mStart, end: mEnd });

            let start = Math.max(0, match.index - 40);
            let end = Math.min(plainText.length, match.index + matchText.length + 40);
            let snippet = plainText.substring(start, end);
            const relativeStart = match.index - start;
            const snippetBefore = snippet.substring(0, relativeStart);
            const snippetMatch = snippet.substring(relativeStart, relativeStart + matchText.length);
            const snippetAfter = snippet.substring(relativeStart + matchText.length);
            
            // Build the Text Fragment anchor
            let fragStart = Math.max(0, match.index - 20);
            let fragEnd = Math.min(plainText.length, match.index + matchText.length + 20);
            let textFragment = encodeURIComponent(plainText.substring(fragStart, fragEnd).trim());
            
            snippets.push({
                html: `...${snippetBefore}<span class="highlight">${snippetMatch}</span>${snippetAfter}...`,
                fragment: textFragment
            });
        }
    return snippets;
}

function getTableConfig(tableParam) {
    const table = tableParam === 'fs_contents' ? 'fs_contents' : 'fs_news';
    const whereClause = table === 'fs_contents' 
        ? "published = 1" 
        : "published = 1 AND (redirect IS NULL OR redirect = '')";
    return { table, whereClause };
}

function getArticleUrl(row, table) {
    if (table === 'fs_contents') {
        return `https://suachualaptop24h.com/ct-${row.alias}.html`;
    } else {
        const cat = row.category_alias || 'tin-tuc';
        const tAlias = row.alias || 'bai-viet';
        return `https://suachualaptop24h.com/${cat}/${tAlias}-n${row.id}.html`;
    }
}

function getEditUrl(row, table) {
    if (table === 'fs_contents') {
        return `https://suachualaptop24h.com/admin_suachualaptop3fwA/index.php?module=contents&view=contents&task=edit&id=${row.id}&page=1`;
    } else {
        return `https://suachualaptop24h.com/admin_suachualaptop3fwA/index.php?module=news&view=news&task=edit&id=${row.id}&page=1`;
    }
}

function getCreatedDate(row) {
    if (typeof row.created_time === 'object' && row.created_time instanceof Date) {
        return row.created_time.toLocaleString('vi-VN');
    }
    return new Date(row.created_time * 1000).toLocaleString('vi-VN');
}


app.get('/', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = 10;
    const requiredValidCount = page * limit;
    
    const { table, whereClause } = getTableConfig(req.query.table);
    
    const connection = await mysql.createConnection(dbConfig);
    
    // We scan all articles and check contextually, no more DB pre-filtering
    let validArticles = [];
    let currentOffset = 0;
    const chunkSize = 200;
    let hasMore = false;
    
    // Chunking Logic: Loop until we have enough valid articles for the requested page
    while (validArticles.length <= requiredValidCount) {
        const sql = `
          SELECT id, title, summary, content, category_alias, alias, created_time 
          FROM ${table} 
          WHERE ${whereClause}
          ORDER BY created_time DESC 
          LIMIT ? OFFSET ?
        `;
        
        const [candidateRows] = await connection.query(sql, [chunkSize, currentOffset]);
        
        if (candidateRows.length === 0) {
            break; // No more rows in database
        }
        
        for (const row of candidateRows) {
            if (textMatchesKeywords(row.title) || 
                textMatchesKeywords(row.summary) || 
                textMatchesKeywords(row.content)) {
                validArticles.push(row);
                // Optimization: if we just need enough to know there's a next page
                if (validArticles.length > requiredValidCount) {
                    break;
                }
            }
        }
        
        currentOffset += chunkSize;
    }
    
    await connection.end();
    
    if (validArticles.length > requiredValidCount) {
        hasMore = true;
    }
    
    const startIndex = (page - 1) * limit;
    const paginatedRows = validArticles.slice(startIndex, startIndex + limit);
    
    const articles = paginatedRows.map(row => {
        const title_html = highlightText(row.title);
        
        const url = getArticleUrl(row, table);
        
        return {
            id: row.id,
            url,
            title_html,
            summary_snippets: extractMatchSnippets(row.summary),
            content_snippets: extractMatchSnippets(row.content),
            created_date: getCreatedDate(row)
        };
    });
    
    res.render('index', {
        articles,
        currentPage: page,
        hasNextPage: hasMore,
        totalRecords: "Đang tải (Chế độ Chunking)",
        currentTable: table
    });
    
  } catch (error) {
    console.error('Error:', error);
    res.status(500).send('Đã xảy ra lỗi: ' + error.message);
  }
});

// Thống kê toàn bộ lỗi
app.get('/api/scan-stats', async (req, res) => {
    try {
        const { table, whereClause } = getTableConfig(req.query.table);
        const connection = await mysql.createConnection(dbConfig);
        const [rows] = await connection.query(`SELECT id, title, summary, content FROM ${table} WHERE ${whereClause}`);
        await connection.end();

        let totalArticlesWithError = 0;
        let totalContextsToFix = 0;
        let articleIds = [];

        for (const row of rows) {
            const hasErrorInTitle = textMatchesKeywords(row.title);
            const hasErrorInSummary = textMatchesKeywords(row.summary);
            const hasErrorInContent = textMatchesKeywords(row.content);

            if (hasErrorInTitle || hasErrorInSummary || hasErrorInContent) {
                totalArticlesWithError++;
                articleIds.push(row.id);

                const snippetsSum = extractMatchSnippets(row.summary).length;
                const snippetsCon = extractMatchSnippets(row.content).length;
                const snippetsTit = extractMatchSnippets(row.title).length;
                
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
});

app.get('/preview', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = 10;
    const requiredValidCount = page * limit;
    
    const { table, whereClause } = getTableConfig(req.query.table);
    
    const connection = await mysql.createConnection(dbConfig);
    
    let validArticles = [];
    let currentOffset = 0;
    const chunkSize = 200;
    let hasMore = false;
    
    while (validArticles.length <= requiredValidCount) {
        const sql = `
          SELECT id, title, summary, content, category_alias, alias, created_time 
          FROM ${table} 
          WHERE ${whereClause}
          ORDER BY created_time DESC 
          LIMIT ? OFFSET ?
        `;
        
        const [candidateRows] = await connection.query(sql, [chunkSize, currentOffset]);
        
        if (candidateRows.length === 0) {
            break;
        }
        
        for (const row of candidateRows) {
            if (!row.content && !row.title && !row.summary) continue;

            let newTitle = row.title || '';
            let newSummary = row.summary || '';
            let newContent = row.content || '';
            let isChanged = false;
            let appliedRules = [];

            for (const rule of replaceRules) {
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

                const heLib = require('he');
                const createEntityTolerantRegex = (string) => {
                    let escaped = String(string).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    let pattern = '';
                    for (const char of escaped) {
                        if (char.charCodeAt(0) > 127) {
                            const dec = heLib.encode(char, {decimal: true});
                            const named = heLib.encode(char, {useNamedReferences: true});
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
                
                // Helper to extract snippets for Content
                const extractSnippets = (originalText, appliedRules) => {
                    if (!originalText) return [];
                    let snippets = [];
                    for (let rule of appliedRules) {
                        const tkPlain = rule.tuKhoa;
                        const ttPlain = rule.thayThe;
                        const tkEnc = he.encode(tkPlain, { decimal: true });
                        const ttEnc = he.encode(ttPlain, { decimal: true });
                        
                        const extractForTerm = (searchStr, replaceStr) => {
                            let idx = originalText.indexOf(searchStr);
                            let attempts = 0;
                            let searchIdx = 0;
                            while(idx !== -1 && attempts < 5) {
                                attempts++;
                                let start = Math.max(0, idx - 120);
                                let end = Math.min(originalText.length, idx + searchStr.length + 120);
                                let snippetOld = originalText.substring(start, end);
                                
                                // Clean up HTML tags nicely to escape for EJS display
                                const escapeHtml = (unsafe) => {
                                    return unsafe.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
                                };
                                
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
                                idx = originalText.indexOf(searchStr, searchIdx);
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
    
    await connection.end();
    
    if (validArticles.length > requiredValidCount) {
        hasMore = true;
    }
    
    const startIndex = (page - 1) * limit;
    const paginatedRows = validArticles.slice(startIndex, startIndex + limit);
    
    res.render('preview', {
        articles: paginatedRows,
        currentPage: page,
        hasNextPage: hasMore,
        currentTable: table
    });
    
  } catch (error) {
    console.error('Error in preview:', error);
    res.status(500).send('Đã xảy ra lỗi: ' + error.message);
  }
});

app.get('/export', async (req, res) => {
  try {
    const activeKeyword = req.query.keyword || null;
    const activeGroup = req.query.group || null;
    
    const connection = await mysql.createConnection(dbConfig);
    
    const { table, whereClause: baseWhere } = getTableConfig(req.query.table);
    
    let keywordsToSearch = [];
    if (activeKeyword) {
        keywordsToSearch.push(activeKeyword);
    } else if (activeGroup && keywordsData[activeGroup]) {
        keywordsToSearch = [...keywordsData[activeGroup]];
        if (activeGroup === 'group1') keywordsToSearch.push('X_NHAT');
    } else {
        keywordsToSearch = [
            ...keywordsData.group1,
            ...keywordsData.group2a,
            ...keywordsData.group2b,
            'X_NHAT'
        ];
    }
    
    const conditions = [];
    const queryParams = [];
    keywordsToSearch.forEach(kw => {
        let sqlKw = kw;
        if (kw === 'X_NHAT') sqlKw = 'nhất';
        conditions.push(`title LIKE ? OR summary LIKE ? OR content LIKE ?`);
        queryParams.push(`%${sqlKw}%`, `%${sqlKw}%`, `%${sqlKw}%`);
    });
    
    let whereClause = conditions.length > 0 ? `WHERE (${conditions.join(' OR ')}) AND ${baseWhere}` : `WHERE 0 = 1`;
    
    let validArticles = [];
    let currentOffset = 0;
    const chunkSize = 200;
    
    // Fetch EVERYTHING matching the keywords
    while (true) {
        const sql = `
          SELECT id, title, summary, content, category_alias, alias, created_time 
          FROM ${table} 
          ${whereClause} 
          ORDER BY created_time DESC 
          LIMIT ? OFFSET ?
        `;
        const [candidateRows] = await connection.query(sql, [...queryParams, chunkSize, currentOffset]);
        if (candidateRows.length === 0) break;
        
        for (const row of candidateRows) {
            const matchedKw = textMatchesKeywords(row.title, keywordsToSearch) || 
                              textMatchesKeywords(row.summary, keywordsToSearch) || 
                              textMatchesKeywords(row.content, keywordsToSearch);
            if (matchedKw) {
                validArticles.push(row);
            }
        }
        currentOffset += chunkSize;
    }
    await connection.end();

    const keywordStats = new Map();
    keywordsToSearch.forEach(kw => {
        let groupName = 'Không xác định';
        let groupKey = '';
        if (kw === 'X_NHAT') groupKey = 'group1';
        else {
            for (const [gName, gKeywords] of Object.entries(keywordsData)) {
                if (gKeywords.includes(kw)) {
                    groupKey = gName;
                    break;
                }
            }
        }
        
        if (groupKey === 'group1') groupName = 'Nhóm 1 - Cấm tuyệt đối';
        else if (groupKey === 'group2a') groupName = 'Nhóm 2a - Đã có case hoặc phân tích xác nhận vi phạm';
        else if (groupKey === 'group2b') groupName = 'Nhóm 2b - Rủi ro theo nguyên tắc nên tránh dù chưa có case cụ thể';
        
        let displayKw = kw;
        if (kw === 'X_NHAT') displayKw = '(... nhất)';
        
        keywordStats.set(kw, {
            group: groupName,
            displayKw: displayKw,
            exactStats: new Map() // Từng từ khóa chính xác -> Map(context -> { errorCount, articleIds: Set })
        });
    });

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Danh sach loi');
    
    worksheet.columns = [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Danh mục', key: 'category', width: 20 },
        { header: 'Tiêu đề', key: 'title', width: 80 },
        { header: 'Ngày tạo', key: 'created', width: 20 },
        { header: 'Link bài viết', key: 'url', width: 25 },
        { header: 'Link sửa', key: 'editUrl', width: 25 },
        { header: 'Đoạn chứa lỗi', key: 'errorSnippet', width: 80 }
    ];
    worksheet.getRow(1).font = { bold: true };

    validArticles.forEach(row => {
        const url = getArticleUrl(row, table);
        const editUrl = getEditUrl(row, table);
        
        const summarySnippets = extractMatchSnippets(row.summary, keywordsToSearch);
        const contentSnippets = extractMatchSnippets(row.content, keywordsToSearch);
        const allSnippets = [...summarySnippets, ...contentSnippets];
        
        // --- Thống kê số lượng & từ khóa chính xác ---
        const texts = [row.title, row.summary, row.content].filter(Boolean);
        
        texts.forEach(htmlText => {
            const plainText = he.decode(htmlText.replace(/<[^>]*>?/gm, ' ')).replace(/\s+/g, ' ');
            const ignoredRanges = getIgnoredRanges(plainText);
            
            keywordsToSearch.forEach(kw => {
                let regex;
                if (kw === 'X_NHAT') {
                    regex = /([a-zA-ZàáãạảăắằẳẵặâấầẩẫậèéẹẻẽêềếểễệđìíĩỉịòóõọỏôốồổỗộơớờởỡợùúũụủưứừửữựỳỵỷỹýÀÁÃẠẢĂẮẰẲẴẶÂẤẦẨẪẬÈÉẸẺẼÊỀẾỂỄỆĐÌÍĨỈỊÒÓÕỌỎÔỐỒỔỖỘƠỚỜỞỠỢÙÚŨỤỦƯỨỪỬỮỰỲỴỶỸÝ]+\s+nhất)/gi;
                } else if (kw === 'Nhất') {
                    regex = /(?<=^|[\s.,!?;:"'\(\[\{>\-])(nhất)(?=[\s.,!?;:"'\)\]\}<\-]?|$)/gi;
                } else {
                    const escapedKw = escapeRegExp(kw);
                    regex = new RegExp(`(?<=^|[\\s.,!?;:"'\\(\\[\\{>\\-])(${escapedKw})(?=[\\s.,!?;:"'\\)\\]\\}<\\-]|$)`, 'gi');
                }
                
                let match;
                while ((match = regex.exec(plainText)) !== null) {
                    if (isRangeIgnored(match.index, match.index + match[0].length, ignoredRanges)) continue;
                    
                    const exactText = match[0].toLowerCase();
                    const stat = keywordStats.get(kw);
                    if (stat) {
                        if (!stat.exactStats.has(exactText)) {
                            stat.exactStats.set(exactText, new Map());
                        }
                        const contextMap = stat.exactStats.get(exactText);
                        
                        const textBefore = plainText.substring(0, match.index);
                        
                        const wordsBefore = textBefore.trim().split(/\s+/).filter(Boolean);
                        const fourWordsBefore = wordsBefore.slice(-4).join(' ');
                        
                        const context = `${fourWordsBefore} ${match[0]}`.trim();
                        
                        if (!contextMap.has(context)) {
                            contextMap.set(context, { errorCount: 0, articleIds: new Set() });
                        }
                        const ctxStat = contextMap.get(context);
                        ctxStat.errorCount++;
                        ctxStat.articleIds.add(row.id);
                    }
                }
            });
        });
        
        if (allSnippets.length === 0) {
            // Trường hợp khớp ở Title mà không khớp ở summary/content thì vẫn ghi nhận 1 dòng
            worksheet.addRow({
                id: row.id,
                category: row.category_alias,
                title: he.decode(row.title),
                created: getCreatedDate(row),
                url: { text: url, hyperlink: url },
                editUrl: { text: editUrl, hyperlink: editUrl }
            });
        } else {
            allSnippets.forEach((snippet) => {
                const mainRow = worksheet.addRow({
                    id: row.id,
                    category: row.category_alias,
                    title: he.decode(row.title),
                    created: getCreatedDate(row),
                    url: { text: url, hyperlink: url },
                    editUrl: { text: editUrl, hyperlink: editUrl }
                });

                const parts = snippet.html.split(/<span class="highlight">|<\/span>/);
                const cell = mainRow.getCell(7); // Cột 7 là Đoạn chứa lỗi
                
                if (parts.length === 3) {
                    cell.value = {
                        richText: [
                            { text: parts[0] },
                            { text: parts[1], font: { color: { argb: 'FFE74C3C' }, bold: true } },
                            { text: parts[2] }
                        ]
                    };
                } else {
                    cell.value = snippet.html.replace(/<span class="highlight">/g, '').replace(/<\/span>/g, '');
                }
                
                cell.alignment = { vertical: 'top', wrapText: true };
            });
        }
    });

    const statsWorksheet = workbook.addWorksheet('Thống kê từ khóa');
    statsWorksheet.columns = [
        { header: 'Nhóm từ khóa', key: 'group', width: 45 },
        { header: 'Từ khóa tìm kiếm', key: 'keyword', width: 25 },
        { header: 'Từ khóa chính xác', key: 'exact', width: 25 },
        { header: 'Ngữ cảnh', key: 'context', width: 50 },
        { header: 'Số lượng lỗi', key: 'errorCount', width: 15 },
        { header: 'Số lượng bài', key: 'articleCount', width: 15 }
    ];
    statsWorksheet.getRow(1).font = { bold: true };
    
    for (const stat of keywordStats.values()) {
        for (const [exactWord, contextMap] of stat.exactStats.entries()) {
            for (const [context, ctxStat] of contextMap.entries()) {
                statsWorksheet.addRow({
                    group: stat.group,
                    keyword: stat.displayKw,
                    exact: exactWord,
                    context: context,
                    errorCount: ctxStat.errorCount,
                    articleCount: ctxStat.articleIds.size
                });
            }
        }
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Danh_sach_loi.xlsx"');

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Error exporting:', error);
    res.status(500).send('Đã xảy ra lỗi khi xuất file');
  }
});

app.get('/live-check', (req, res) => {
    res.render('live-check', { currentTable: req.query.table || 'fs_news' });
});

app.get('/api/live-check-stream', async (req, res) => {
    // 1. Setup SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event, data) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
        const { table, whereClause } = getTableConfig(req.query.table);
        const connection = await mysql.createConnection(dbConfig);
        
        // Lấy tất cả bài viết đã publish (9000+ bài)
        const sql = `
          SELECT id, title, summary, content, category_alias, alias, created_time 
          FROM ${table} 
          WHERE ${whereClause}
          ORDER BY id DESC 
        `;
        const [rows] = await connection.query(sql);
        await connection.end();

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

        const axios = require('axios');
        const https = require('https');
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
                    const summaryHtml = $('.summary').html() || $('.news-summary').html() || $('meta[name="description"]').attr('content') || '';
                    const contentHtml = $('#content_detail').html() || $('.content_detail').html() || $('.news-content').html() || '';
                    
                    const titleSnippets = extractMatchSnippets(titleHtml);
                    const summarySnippets = extractMatchSnippets(summaryHtml);
                    const contentSnippets = extractMatchSnippets(contentHtml);
                    
                    if (titleSnippets.length > 0 || summarySnippets.length > 0 || contentSnippets.length > 0) {
                        return {
                            ...article,
                            title_html: highlightText(titleHtml) || highlightText(article.dbTitle) || article.dbTitle,
                            title_snippets: titleSnippets,
                            summary_snippets: summarySnippets,
                            content_snippets: contentSnippets
                        };
                    }
                    return null;
                } catch (err) {
                    // Bỏ qua lỗi kết nối cục bộ của 1 bài để không làm sập tiến trình
                    return null; 
                }
            });
            
            const chunkResults = await Promise.all(promises);
            processedCount += chunk.length;
            
            const foundErrors = chunkResults.filter(Boolean);
            errorArticles += foundErrors.length;
            
            // Báo cáo tiến độ về trình duyệt
            sendEvent('progress', { 
                processed: processedCount, 
                total: targetArticles.length,
                currentUrl: chunk[0].url // Lấy 1 url đại diện làm tên tiến trình đang quét
            });
            
            // Nếu có bài lỗi, báo cáo ngay lập tức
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
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
