const he = require('he');

function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const createEntityTolerantPatternString = (string) => {
    let escaped = escapeRegExp(String(string));
    let pattern = '';
    for (const char of escaped) {
        if (char === ' ') {
            pattern += `(?: |&nbsp;|&#160;|&#xa0;|&amp;nbsp;)`;
        } else if (char.charCodeAt(0) > 127) {
            const dec = he.encode(char, {decimal: true});
            const named = he.encode(char, {useNamedReferences: true});
            pattern += `(?:${char}|${escapeRegExp(dec)}|${escapeRegExp(named)})`;
        } else {
            pattern += char;
        }
    }
    return pattern;
};

function getIgnoredRanges(text, ruleSet) {
    const ranges = [];
    if (!text || !ruleSet) return ranges;

    const compiled = ruleSet.compiledIgnoreRules;
    if (compiled && compiled.length > 0) {
        const lowerText = text.toLowerCase();
        for (let i = 0; i < compiled.length; i++) {
            const lowerSearchStr = compiled[i];
            let idx = lowerText.indexOf(lowerSearchStr);
            while (idx !== -1) {
                ranges.push({ start: idx, end: idx + lowerSearchStr.length });
                idx = lowerText.indexOf(lowerSearchStr, idx + lowerSearchStr.length);
            }
        }
        return ranges;
    }

    if (!ruleSet.ignoreRules || ruleSet.ignoreRules.length === 0) return ranges;
    const lowerText = text.toLowerCase();

    for (const rule of ruleSet.ignoreRules) {
        const findRanges = (searchStr) => {
            const lowerSearchStr = searchStr.toLowerCase();
            let idx = lowerText.indexOf(lowerSearchStr);
            while (idx !== -1) {
                ranges.push({ start: idx, end: idx + lowerSearchStr.length });
                idx = lowerText.indexOf(lowerSearchStr, idx + lowerSearchStr.length);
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

function isArticleIgnored(title, ruleSet) {
    if (ruleSet && ruleSet.isLocationSet && title) {
        if (/(thông báo|khai trương)/i.test(title)) {
            return true;
        }
    }
    return false;
}

function textMatchesKeywords(htmlText, ruleSet) {
    if (!htmlText || !ruleSet || !ruleSet.plainMegaRegex) return false;
    const plainText = he.decode(htmlText.replace(/<[^>]*>?/gm, ' ')).replace(/\s+/g, ' ');

    ruleSet.plainMegaRegex.lastIndex = 0;
    let ignoredRanges = null;
    let match;
    while ((match = ruleSet.plainMegaRegex.exec(plainText)) !== null) {
        if (ignoredRanges === null) {
            ignoredRanges = getIgnoredRanges(plainText, ruleSet);
        }
        if (!isRangeIgnored(match.index, match.index + match[0].length, ignoredRanges)) {
            return true;
        }
    }
    return false;
}

function highlightText(text, ruleSet) {
    if (!text || !ruleSet) return '';
    let res = text;

    let ignoredRanges = null;
    const matches = [];

    for (const rule of ruleSet.compiledRules) {
        rule.regex.lastIndex = 0;
        let m;
        while ((m = rule.regex.exec(res)) !== null) {
            const mStart = m.index;
            const mEnd = m.index + m[0].length;
            if (ignoredRanges === null) {
                ignoredRanges = getIgnoredRanges(res, ruleSet);
            }

            if (!isRangeIgnored(mStart, mEnd, ignoredRanges)) {
                let overlap = false;
                for (const existing of matches) {
                    if (Math.max(mStart, existing.start) < Math.min(mEnd, existing.end)) {
                        overlap = true;
                        break;
                    }
                }
                if (!overlap) {
                    matches.push({ start: mStart, end: mEnd, text: m[0] });
                }
            }
        }
    }

    matches.sort((a, b) => b.start - a.start);
    for (const m of matches) {
        res = res.substring(0, m.start) + `<span class="highlight">${m.text}</span>` + res.substring(m.end);
    }

    return res;
}

function extractMatchSnippets(htmlText, ruleSet) {
    if (!htmlText || !ruleSet || !ruleSet.plainMegaRegex) return [];

    let modifiedHtml = htmlText.replace(/<br\s*\/?>/gi, '\n')
                               .replace(/<\/?p[^>]*>/gi, '\n')
                               .replace(/<\/?div[^>]*>/gi, '\n');
    let plainText = he.decode(modifiedHtml.replace(/<[^>]*>?/gm, ' '));
    plainText = plainText.replace(/[\t\f\v \u00a0]+/g, ' ').replace(/\n\s*\n/g, '\n\n').trim();
    if (!plainText) return [];

    let snippets = [];
    let matchedRanges = [];
    let ignoredRanges = null;

    ruleSet.plainMegaRegex.lastIndex = 0;

    let match;
    let attempts = 0;
    while ((match = ruleSet.plainMegaRegex.exec(plainText)) !== null && attempts++ < 100) {
        const matchText = match[0];
        const mStart = match.index;
        const mEnd = match.index + matchText.length;

        if (ignoredRanges === null) {
            ignoredRanges = getIgnoredRanges(plainText, ruleSet);
        }
        if (isRangeIgnored(mStart, mEnd, ignoredRanges)) continue;

        let isOverlap = false;
        for (let r of matchedRanges) {
            if (Math.max(mStart, r.start) < Math.min(mEnd, r.end)) {
                isOverlap = true;
                break;
            }
        }
        if (isOverlap) continue;

        matchedRanges.push({ start: mStart, end: mEnd });

        let start = Math.max(0, match.index - 150);
        let end = Math.min(plainText.length, match.index + matchText.length + 150);
        let snippet = plainText.substring(start, end);
        const relativeStart = match.index - start;
        const snippetBefore = snippet.substring(0, relativeStart);
        const snippetMatch = snippet.substring(relativeStart, relativeStart + matchText.length);
        const snippetAfter = snippet.substring(relativeStart + matchText.length);

        let fragStart = Math.max(0, match.index - 20);
        let fragEnd = Math.min(plainText.length, match.index + matchText.length + 20);
        let textFragment = encodeURIComponent(plainText.substring(fragStart, fragEnd).trim());

        let snippetHtml = `...${snippetBefore}<span class="highlight">${snippetMatch}</span>${snippetAfter}...`;
        snippetHtml = snippetHtml.replace(/\n/g, '<br>');

        snippets.push({
            html: snippetHtml,
            fragment: textFragment,
            keyword: matchText.trim().toLowerCase().replace(/\s+/g, ' ')
        });
    }
    return snippets;
}

function extractRawHtmlSnippets(htmlText, ruleSet) {
    if (!htmlText || !ruleSet || !ruleSet.plainMegaRegex) return [];

    let matches = [];
    let matchedRanges = [];
    let ignoredRanges = null;

    ruleSet.plainMegaRegex.lastIndex = 0;
    const { plainText, map } = buildMap(htmlText);

    let match;
    let attempts = 0;
    while ((match = ruleSet.plainMegaRegex.exec(plainText)) !== null && attempts++ < 100) {
        const mStart = match.index;
        const mEnd = match.index + match[0].length;

        if (ignoredRanges === null) {
            ignoredRanges = getIgnoredRanges(plainText, ruleSet);
        }
        if (isRangeIgnored(mStart, mEnd, ignoredRanges)) continue;

        let isOverlap = false;
        for (let r of matchedRanges) {
            if (Math.max(mStart, r.start) < Math.min(mEnd, r.end)) {
                isOverlap = true;
                break;
            }
        }
        if (isOverlap) continue;

        matchedRanges.push({ start: mStart, end: mEnd });

        let htmlStart = map[mStart];
        let htmlEnd = mEnd < map.length ? map[mEnd] : htmlText.length;

        let contextStart = Math.max(0, htmlStart - 300);
        let contextEnd = Math.min(htmlText.length, htmlEnd + 300);

        // Cố gắng mở rộng đến các thẻ đóng/mở gần nhất để lấy trọn vẹn 1 đoạn HTML (VD: <p>, <div>, <br>)
        const leftBoundary = htmlText.substring(0, htmlStart).lastIndexOf('<p');
        const leftBoundaryDiv = htmlText.substring(0, htmlStart).lastIndexOf('<div');
        const leftBoundaryBr = htmlText.substring(0, htmlStart).lastIndexOf('<br');
        const maxLeft = Math.max(leftBoundary, leftBoundaryDiv, leftBoundaryBr);
        if (maxLeft !== -1 && htmlStart - maxLeft < 1000) contextStart = maxLeft;

        const rightBoundary = htmlText.indexOf('</p>', htmlEnd);
        const rightBoundaryDiv = htmlText.indexOf('</div>', htmlEnd);
        const rightBoundaryBr = htmlText.indexOf('<br', htmlEnd);

        let minRight = htmlText.length;
        if (rightBoundary !== -1 && rightBoundary - htmlEnd < 1000) minRight = Math.min(minRight, rightBoundary + 4);
        if (rightBoundaryDiv !== -1 && rightBoundaryDiv - htmlEnd < 1000) minRight = Math.min(minRight, rightBoundaryDiv + 6);
        if (rightBoundaryBr !== -1 && rightBoundaryBr - htmlEnd < 1000) minRight = Math.min(minRight, rightBoundaryBr);
        if (minRight !== htmlText.length) contextEnd = minRight;

        let rawHtmlBlock = htmlText.substring(contextStart, contextEnd);

        // Find the rule that matched
        const matchedKw = match[0].trim().toLowerCase().replace(/\s+/g, ' ');
        let rule = ruleSet.replaceRules.find(r => r.tuKhoa.trim().toLowerCase().replace(/\s+/g, ' ') === matchedKw);

        if (rule) {
            matches.push({
                tuKhoa: rule.tuKhoa,
                thayThe: rule.thayThe,
                rawHtmlBlock: rawHtmlBlock,
                contextStart,
                contextEnd
            });
        }
    }

    return matches;
}

function buildMap(html) {
    let plainText = '';
    let map = [];
    let inTag = false;

    let i = 0;
    while (i < html.length) {
        if (html[i] === '<') {
            inTag = true;
            let tagStart = i;
            while (i < html.length && html[i] !== '>') {
                i++;
            }
            plainText += ' ';
            map.push(tagStart);
            i++;
        } else if (html[i] === '&') {
            let end = i;
            while (end < html.length && html[end] !== ';' && end - i < 10) {
                end++;
            }
            if (html[end] === ';') {
                const entity = html.substring(i, end + 1);
                const decoded = he.decode(entity);
                for (let j = 0; j < decoded.length; j++) {
                    plainText += decoded[j];
                    map.push(i);
                }
                i = end + 1;
            } else {
                plainText += html[i];
                map.push(i);
                i++;
            }
        } else {
            plainText += html[i];
            map.push(i);
            i++;
        }
    }

    let collapsedText = '';
    let collapsedMap = [];
    let lastWasSpace = false;
    for (let k = 0; k < plainText.length; k++) {
        const char = plainText[k];
        const isSpace = /\s/.test(char);
        if (isSpace) {
            if (!lastWasSpace) {
                collapsedText += ' ';
                collapsedMap.push(map[k]);
                lastWasSpace = true;
            }
        } else {
            collapsedText += char;
            collapsedMap.push(map[k]);
            lastWasSpace = false;
        }
    }

    return { plainText: collapsedText, map: collapsedMap };
}

function replaceAllInHTML(html, plainMegaRegex, rulesMap) {
    if (!html) return html;
    const { plainText, map } = buildMap(html);

    let matches = [];
    plainMegaRegex.lastIndex = 0;
    plainText.replace(plainMegaRegex, (match, ...args) => {
        const offset = args[args.length - 2];
        matches.push({
            start: offset,
            end: offset + match.length,
            text: match
        });
        return match;
    });

    if (matches.length === 0) return html;

    matches.sort((a, b) => b.start - a.start);

    let newHtml = html;
    for (const m of matches) {
        let htmlStart = map[m.start];
        let htmlEnd = m.end < map.length ? map[m.end] : html.length;

        const matchedHtml = newHtml.substring(htmlStart, htmlEnd);

        let preservedHTML = '';
        let inTag = false;
        for (let i = 0; i < matchedHtml.length; i++) {
            if (matchedHtml[i] === '<') inTag = true;
            if (inTag) preservedHTML += matchedHtml[i];
            else if (matchedHtml[i] === '\n' || matchedHtml[i] === '\r') preservedHTML += matchedHtml[i];
            if (matchedHtml[i] === '>') inTag = false;
        }

        const key = m.text.trim().toLowerCase().replace(/\s+/g, ' ');
        let replacement = rulesMap[key];
        if (replacement === undefined) replacement = rulesMap[m.text.trim().toLowerCase()];
        if (replacement === undefined) continue;

        const replacedHtml = replacement + preservedHTML;
        newHtml = newHtml.substring(0, htmlStart) + replacedHtml + newHtml.substring(htmlEnd);
    }

    return newHtml;
}

module.exports = {
    escapeRegExp,
    createEntityTolerantPatternString,
    getIgnoredRanges,
    isRangeIgnored,
    isArticleIgnored,
    textMatchesKeywords,
    highlightText,
    extractMatchSnippets,
    extractRawHtmlSnippets,
    buildMap,
    replaceAllInHTML
};
