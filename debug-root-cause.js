const he = require('he');
const xlsx = require('xlsx');
const mysql = require('mysql2/promise');

function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildMap(html) {
    let plainText = '';
    let map = [];
    let i = 0;
    while (i < html.length) {
        if (html[i] === '<') {
            let tagStart = i;
            while (i < html.length && html[i] !== '>') i++;
            plainText += ' ';
            map.push(tagStart);
            i++;
        } else if (html[i] === '&') {
            let end = i;
            while (end < html.length && html[end] !== ';' && end - i < 10) end++;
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

async function main() {
    // Load Excel rules - exactly as update_db.js does
    const workbook = xlsx.readFile('Lọc từ khóa _Nhất, Hàng Đầu_.xlsx');
    const sheet = workbook.Sheets['Thống kê từ khóa'];
    const data = xlsx.utils.sheet_to_json(sheet, { header: 1 });

    const replaceRules = [];
    for (let i = 1; i < data.length; i++) {
        const row = data[i];
        if (!row || row.length < 5) continue;
        const tuKhoa = row[1];
        const thayThe = row[4] ? String(row[4]) : '';
        if (tuKhoa && thayThe && thayThe.trim().toUpperCase() !== 'BỎ QUA') {
            replaceRules.push({
                tuKhoa: String(tuKhoa).trim(),
                thayThe: thayThe.trim()
            });
        }
    }

    // Check if the problematic rule exists
    const targetRule = replaceRules.find(r => r.tuKhoa === 'tạp. Điều tuyệt vời nhất');
    console.log('=== BƯỚC 1: Rule có tồn tại trong replaceRules? ===');
    console.log('Tìm thấy rule:', targetRule ? 'CÓ' : 'KHÔNG');
    if (targetRule) console.log('  tuKhoa:', targetRule.tuKhoa, '→ thayThe:', targetRule.thayThe);

    // Build regex - exactly as update_db.js does
    const plainKeywordsPattern = replaceRules
        .map(r => escapeRegExp(r.tuKhoa))
        .sort((a, b) => b.length - a.length)
        .join('|');
    const plainMegaRegex = new RegExp(`(?<=^|[\\s.,!?;:"'\\(\\[\\{>\\-])(?:${plainKeywordsPattern})(?=[\\s.,!?;:"'\\)\\]\\}<\\-]|$)`, 'gi');

    const rulesMap = {};
    for (const r of replaceRules) {
        const key = r.tuKhoa.trim().toLowerCase().replace(/\s+/g, ' ');
        rulesMap[key] = r.thayThe;
    }

    // Check if rulesMap has the key
    const mapKey = 'tạp. điều tuyệt vời nhất';
    console.log('\n=== BƯỚC 2: Key có tồn tại trong rulesMap? ===');
    console.log('rulesMap[key]:', rulesMap[mapKey] !== undefined ? 'CÓ → ' + rulesMap[mapKey] : 'KHÔNG');

    // Test regex on plain text
    console.log('\n=== BƯỚC 3: Regex có match plain text? ===');
    const testStr = 'phức tạp. Điều tuyệt vời nhất là Macbook';
    const matches = [];
    testStr.replace(plainMegaRegex, (m, ...args) => {
        matches.push({ text: m, offset: args[args.length - 2] });
        return m;
    });
    console.log('Matches trên plain text:', matches);

    // Get article 10177 from DB
    const connection = await mysql.createConnection({
        host: '127.0.0.1', port: 3310, user: 'root', password: '', database: 'suachua_thang'
    });
    const [rows] = await connection.query('SELECT content FROM fs_news WHERE id = 10177');
    const content = rows[0].content;

    // Build map and test
    console.log('\n=== BƯỚC 4: buildMap trên HTML thực tế ===');
    const { plainText, map } = buildMap(content);
    const idx = plainText.indexOf('tạp. Điều tuyệt vời nhất');
    console.log('Tìm thấy trong plainText tại vị trí:', idx);
    if (idx >= 0) {
        console.log('Ngữ cảnh:', plainText.substring(idx - 10, idx + 35));
    }

    // Test regex on actual plainText
    console.log('\n=== BƯỚC 5: Regex match trên plainText thực tế ===');
    const matches2 = [];
    plainText.replace(plainMegaRegex, (m, ...args) => {
        if (m.includes('tuyệt vời')) {
            matches2.push({ text: m, offset: args[args.length - 2] });
        }
        return m;
    });
    console.log('Matches liên quan đến "tuyệt vời":', matches2);

    // Now check the EXACT same logic as update_db.js buildMap (with \\s bug)
    console.log('\n=== BƯỚC 6: Kiểm tra lỗi escape trong buildMap của update_db.js ===');
    // update_db.js line 98 has: /\\s/ instead of /\s/
    const testChar = ' ';
    console.log('  /\\s/.test(" "):', /\s/.test(testChar));      // correct
    console.log('  /\\\\s/.test(" "):', /\\s/.test(testChar));   // double-escaped = BUG?

    const testNewline = '\n';
    console.log('  /\\s/.test("\\n"):', /\s/.test(testNewline));
    console.log('  /\\\\s/.test("\\n"):', /\\s/.test(testNewline));

    // Simulate update_db.js buildMap with the escaped regex
    console.log('\n=== BƯỚC 7: buildMap giả lập với /\\\\s/ (như update_db.js) ===');
    let collapsedText2 = '';
    let lastWasSpace2 = false;
    const rawPlainText = 'abc\n  def  ghi'; // test string with whitespace
    for (let k = 0; k < rawPlainText.length; k++) {
        const char = rawPlainText[k];
        const isSpace = /\\s/.test(char) || char === ' ' || char === '\\n';
        if (isSpace) {
            if (!lastWasSpace2) {
                collapsedText2 += '_';
                lastWasSpace2 = true;
            }
        } else {
            collapsedText2 += char;
            lastWasSpace2 = false;
        }
    }
    console.log('  Kết quả (update_db.js logic):', JSON.stringify(collapsedText2));

    let collapsedText3 = '';
    let lastWasSpace3 = false;
    for (let k = 0; k < rawPlainText.length; k++) {
        const char = rawPlainText[k];
        const isSpace = /\s/.test(char);
        if (isSpace) {
            if (!lastWasSpace3) {
                collapsedText3 += '_';
                lastWasSpace3 = true;
            }
        } else {
            collapsedText3 += char;
            lastWasSpace3 = false;
        }
    }
    console.log('  Kết quả (logic đúng):        ', JSON.stringify(collapsedText3));

    // Same with rulesMap key lookup
    console.log('\n=== BƯỚC 8: Kiểm tra lỗi escape trong rulesMap key lookup (update_db.js line 172) ===');
    const testKey1 = 'tạp. điều tuyệt vời nhất';
    const testKey2 = testKey1.replace(/\\s+/g, ' '); // double-escaped
    const testKey3 = testKey1.replace(/\s+/g, ' ');  // correct
    console.log('  Key gốc:', JSON.stringify(testKey1));
    console.log('  Key (update_db.js /\\\\s+/):', JSON.stringify(testKey2));
    console.log('  Key (đúng /\\s+/):', JSON.stringify(testKey3));
    console.log('  Giống nhau?', testKey2 === testKey3);

    await connection.end();
}

main().catch(e => console.error(e));
