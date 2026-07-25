const he = require('he');
const ExcelJS = require('exceljs');
const ArticleModel = require('../models/ArticleModel');
const { getActiveRuleSet } = require('../models/RuleSetModel');
const { getArticleUrl, getEditUrl, getCreatedDate, getTableConfig } = require('../utils/linkHelper');
const { textMatchesKeywords, extractMatchSnippets, getIgnoredRanges, isRangeIgnored, escapeRegExp, isArticleIgnored } = require('../utils/textHelper');
const keywordsData = require('../config/keywords');
const pool = require('../config/database');

class ExportController {
    static async getExport(req, res) {
        try {
            const activeKeyword = req.query.keyword || null;
            const activeGroup = req.query.group || null;
            const keywordSetParam = req.query.keywordSet || '1';
            const ruleSet = getActiveRuleSet(req);
            
            const { table, whereClause: baseWhere } = getTableConfig(req.query.table);
            
            let keywordsToSearch = [];
            if (keywordSetParam === '2') {
                keywordsToSearch = ruleSet.replaceRules.map(r => r.tuKhoa);
            } else {
                if (activeKeyword) {
                    keywordsToSearch.push(activeKeyword);
                } else if (activeGroup && keywordsData[activeGroup]) {
                    keywordsToSearch = [...keywordsData[activeGroup]];
                    if (activeGroup === 'group1') keywordsToSearch.push('X_NHAT');
                } else {
                    keywordsToSearch = [
                        ...(keywordsData.group1 || []),
                        ...(keywordsData.group2a || []),
                        ...(keywordsData.group2b || []),
                        'X_NHAT'
                    ];
                }
            }
            
            const conditions = [];
            const queryParams = [];
            keywordsToSearch.forEach(kw => {
                let sqlKw = kw;
                if (kw === 'X_NHAT') sqlKw = 'nhất';
                conditions.push(`title LIKE ? OR summary LIKE ? OR content LIKE ?`);
                queryParams.push(`%${sqlKw}%`, `%${sqlKw}%`, `%${sqlKw}%`);
            });
            
            let validArticles = [];
            let currentOffset = 0;
            const chunkSize = 200;
            
            while (true) {
                const { rows } = await ArticleModel.searchArticles(req.query.table, conditions, queryParams, chunkSize, currentOffset);
                if (rows.length === 0) break;
                
                for (const row of rows) {
                    if (isArticleIgnored(row.title, ruleSet)) continue;
                    const matchedKw = textMatchesKeywords(row.title, ruleSet) || 
                                      textMatchesKeywords(row.summary, ruleSet) || 
                                      textMatchesKeywords(row.content, ruleSet);
                    if (matchedKw) {
                        validArticles.push(row);
                    }
                }
                currentOffset += chunkSize;
            }

            const keywordStats = new Map();
            keywordsToSearch.forEach(kw => {
                let groupName = 'Không xác định';
                let groupKey = '';
                if (kw === 'X_NHAT') groupKey = 'group1';
                else {
                    for (const [gName, gKeywords] of Object.entries(keywordsData)) {
                        if (Array.isArray(gKeywords) && gKeywords.includes(kw)) {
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
                
                const summarySnippets = extractMatchSnippets(row.summary, ruleSet);
                const contentSnippets = extractMatchSnippets(row.content, ruleSet);
                const allSnippets = [...summarySnippets, ...contentSnippets];
                
                const texts = [row.title, row.summary, row.content].filter(Boolean);
                
                texts.forEach(htmlText => {
                    const plainText = he.decode(htmlText.replace(/<[^>]*>?/gm, ' ')).replace(/\s+/g, ' ');
                    const ignoredRanges = getIgnoredRanges(plainText, ruleSet);
                    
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
                        const cell = mainRow.getCell(7);
                        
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
    }
}

module.exports = ExportController;
