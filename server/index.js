const express = require('express');
const mysql = require('mysql2/promise');
const path = require('path');
const fs = require('fs');
const ExcelJS = require('exceljs');
const he = require('he');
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

// Helper to escape regex
function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Check if text matches the active keywords using precise JS Regex
function textMatchesKeywords(text, keywordsToSearch) {
    if (!text) return false;
    
    for (const kw of keywordsToSearch) {
        if (kw === 'X_NHAT') {
            const regexNhat = /([a-zA-ZàáãạảăắằẳẵặâấầẩẫậèéẹẻẽêềếểễệđìíĩỉịòóõọỏôốồổỗộơớờởỡợùúũụủưứừửữựỳỵỷỹýÀÁÃẠẢĂẮẰẲẴẶÂẤẦẨẪẬÈÉẸẺẼÊỀẾỂỄỆĐÌÍĨỈỊÒÓÕỌỎÔỐỒỔỖỘƠỚỜỞỠỢÙÚŨỤỦƯỨỪỬỮỰỲỴỶỸÝ]+\s+nhất)/i;
            if (regexNhat.test(text)) return true;
        } else if (kw === 'Nhất') {
            const regexStandaloneNhat = /(?<=^|[\s.,!?;:"'\(\[\{>\-])(nhất)(?=[\s.,!?;:"'\)\]\}<\-]?|$)/i;
            if (regexStandaloneNhat.test(text)) return true;
        } else {
            const escapedKw = escapeRegExp(kw);
            const regex = new RegExp(`(?<=^|[\\s.,!?;:"'\\(\\[\\{>\\-])(${escapedKw})(?=[\\s.,!?;:"'\\)\\]\\}<\\-]|$)`, 'i');
            if (regex.test(text)) return true;
        }
    }
    return false;
}

// Highlight text function
function highlightText(text, keywordsToSearch) {
    if (!text) return '';
    let result = text;
    
    // Sort keywords by length descending to match longer keywords first
    const sortedKeywords = [...new Set(keywordsToSearch)].sort((a, b) => {
        if (a === 'X_NHAT') return -1;
        if (b === 'X_NHAT') return 1;
        return b.length - a.length;
    });
    
    sortedKeywords.forEach(kw => {
        if (kw === 'X_NHAT') {
            const regexNhat = /([a-zA-ZàáãạảăắằẳẵặâấầẩẫậèéẹẻẽêềếểễệđìíĩỉịòóõọỏôốồổỗộơớờởỡợùúũụủưứừửữựỳỵỷỹýÀÁÃẠẢĂẮẰẲẴẶÂẤẦẨẪẬÈÉẸẺẼÊỀẾỂỄỆĐÌÍĨỈỊÒÓÕỌỎÔỐỒỔỖỘƠỚỜỞỠỢÙÚŨỤỦƯỨỪỬỮỰỲỴỶỸÝ]+\s+nhất)/gi;
            result = result.replace(regexNhat, '<span class="highlight">$1</span>');
        } else if (kw === 'Nhất') {
            const regexStandaloneNhat = /(?<=^|[\s.,!?;:"'\(\[\{>\-])(nhất)(?=[\s.,!?;:"'\)\]\}<\-]?|$)/gi;
            result = result.replace(regexStandaloneNhat, (match, p1, offset, string) => {
                const before = string.substring(0, offset);
                if (before.lastIndexOf('<span') > before.lastIndexOf('</span')) return match;
                return `<span class="highlight">${match}</span>`;
            });
        } else {
            const escapedKw = escapeRegExp(kw);
            const regex = new RegExp(`(?<=^|[\\s.,!?;:"'\\(\\[\\{>\\-])(${escapedKw})(?=[\\s.,!?;:"'\\)\\]\\}<\\-]|$)`, 'gi');
            result = result.replace(regex, '<span class="highlight">$1</span>');
        }
    });
    
    return result;
}

function extractMatchSnippets(htmlText, keywordsToSearch) {
    if (!htmlText) return [];
    // Normalize whitespaces to prevent huge gaps in Excel / Google Sheets
    const plainText = he.decode(htmlText.replace(/<[^>]*>?/gm, ' ')).replace(/\s+/g, ' ');
    let snippets = [];
    let matchedRanges = []; // Lưu lại các vị trí đã match để chống trùng lặp
    
    const sortedKeywords = [...new Set(keywordsToSearch)].sort((a, b) => {
        if (a === 'X_NHAT') return -1;
        if (b === 'X_NHAT') return 1;
        return b.length - a.length;
    });
    
    sortedKeywords.forEach(kw => {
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
        let attempts = 0;
        while ((match = regex.exec(plainText)) !== null && attempts++ < 100) {
            const matchText = match[0];
            const mStart = match.index;
            const mEnd = match.index + matchText.length;
            
            // Kiểm tra xem đoạn match này có bị trùng/chồng lấn với các match trước đó không
            let isOverlap = false;
            for (let range of matchedRanges) {
                if (Math.max(mStart, range.start) < Math.min(mEnd, range.end)) {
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
    });
    return snippets;
}

app.get('/', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const activeKeyword = req.query.keyword || null;
    const activeGroup = req.query.group || null;
    const limit = 10;
    const requiredValidCount = page * limit;
    
    const connection = await mysql.createConnection(dbConfig);
    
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
    
    // Build LIKE conditions for fast pre-filtering in MySQL
    const conditions = [];
    const queryParams = [];
    
    keywordsToSearch.forEach(kw => {
        let sqlKw = kw;
        if (kw === 'X_NHAT') sqlKw = 'nhất';
        
        conditions.push(`title LIKE ? OR summary LIKE ? OR content LIKE ?`);
        queryParams.push(`%${sqlKw}%`, `%${sqlKw}%`, `%${sqlKw}%`);
    });
    
    let whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' OR ')}` : `WHERE 0 = 1`;
    
    let validArticles = [];
    let currentOffset = 0;
    const chunkSize = 100;
    let hasMore = false;
    
    // Chunking Logic: Loop until we have enough valid articles for the requested page
    while (validArticles.length <= requiredValidCount) {
        const sql = `
          SELECT id, title, summary, content, category_alias, alias, created_time 
          FROM fs_news 
          ${whereClause} 
          ORDER BY created_time DESC 
          LIMIT ? OFFSET ?
        `;
        
        const [candidateRows] = await connection.query(sql, [...queryParams, chunkSize, currentOffset]);
        
        if (candidateRows.length === 0) {
            break; // No more rows in database
        }
        
        for (const row of candidateRows) {
            if (textMatchesKeywords(row.title, keywordsToSearch) || 
                textMatchesKeywords(row.summary, keywordsToSearch) || 
                textMatchesKeywords(row.content, keywordsToSearch)) {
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
        const title_html = highlightText(row.title, keywordsToSearch);
        
        const cat = row.category_alias || 'tin-tuc';
        const tAlias = row.alias || 'bai-viet';
        const url = `https://suachualaptop24h.com/${cat}/${tAlias}-n${row.id}.html`;
        
        return {
            id: row.id,
            url,
            title_html,
            summary_snippets: extractMatchSnippets(row.summary, keywordsToSearch),
            content_snippets: extractMatchSnippets(row.content, keywordsToSearch),
            created_date: new Date(row.created_time * 1000).toLocaleString('vi-VN')
        };
    });
    
    res.render('index', {
        articles,
        keywordsData,
        currentPage: page,
        hasNextPage: hasMore,
        totalRecords: "Đang tải (Chế độ Chunking)", // Will display as dynamic text
        activeKeyword,
        activeGroup
    });
    
  } catch (error) {
    console.error('Error:', error);
    res.status(500).send('Đã xảy ra lỗi: ' + error.message);
  }
});

app.get('/export', async (req, res) => {
  try {
    const activeKeyword = req.query.keyword || null;
    const activeGroup = req.query.group || null;
    
    const connection = await mysql.createConnection(dbConfig);
    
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
    
    let whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' OR ')}` : `WHERE 0 = 1`;
    
    let validArticles = [];
    let currentOffset = 0;
    const chunkSize = 200;
    
    // Fetch EVERYTHING matching the keywords
    while (true) {
        const sql = `
          SELECT id, title, summary, content, category_alias, alias, created_time 
          FROM fs_news 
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

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Danh sach loi');
    
    worksheet.columns = [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Danh mục', key: 'category', width: 20 },
        { header: 'Tiêu đề', key: 'title', width: 100 },
        { header: 'Ngày tạo', key: 'created', width: 20 },
        { header: 'Link bài viết', key: 'url', width: 25 },
        { header: 'Link sửa', key: 'editUrl', width: 25 }
    ];

    validArticles.forEach(row => {
        const cat = row.category_alias || 'tin-tuc';
        const tAlias = row.alias || 'bai-viet';
        const url = `https://suachualaptop24h.com/${cat}/${tAlias}-n${row.id}.html`;
        const editUrl = `https://suachualaptop24h.com/admin_suachualaptop3fwA/index.php?module=news&view=news&task=edit&id=${row.id}&page=1`;
        
        const mainRow = worksheet.addRow({
            id: row.id,
            category: row.category_alias,
            title: he.decode(row.title),
            created: new Date(row.created_time * 1000).toLocaleString('vi-VN'),
            url: { text: url, hyperlink: url },
            editUrl: { text: editUrl, hyperlink: editUrl }
        });
        mainRow.font = { bold: true };
        
        const summarySnippets = extractMatchSnippets(row.summary, keywordsToSearch);
        const contentSnippets = extractMatchSnippets(row.content, keywordsToSearch);
        
        const addSnippetRow = (snippet) => {
            const parts = snippet.html.split(/<span class="highlight">|<\/span>/);
            let snippetRow;
            if (parts.length === 3) {
                const richText = [
                    { text: '   ↳ ' + parts[0] },
                    { text: parts[1], font: { color: { argb: 'FFE74C3C' } } },
                    { text: parts[2] }
                ];
                snippetRow = worksheet.addRow({ title: 'dummy' });
                snippetRow.getCell('title').value = { richText: richText };
            } else {
                const cleanText = snippet.html.replace(/<span class="highlight">/g, '').replace(/<\/span>/g, '');
                snippetRow = worksheet.addRow({ title: '   ↳ ' + cleanText });
            }
            snippetRow.font = { color: { argb: 'FF000000' } }; // Black text
        };

        summarySnippets.forEach(addSnippetRow);
        contentSnippets.forEach(addSnippetRow);
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="Danh_sach_loi.xlsx"');

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Error exporting:', error);
    res.status(500).send('Đã xảy ra lỗi khi xuất file');
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
