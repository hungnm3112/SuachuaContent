const mysql = require('mysql2/promise');
const keywordsData = require('../keywords.json');

const dbConfig = { host: 'localhost', user: 'root', password: '', database: 'suachua_thang' };

function escapeRegExp(string) { return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function textMatchesKeywords(text, keywordsToSearch) {
    if (!text) return false;
    for (const kw of keywordsToSearch) {
        if (kw === 'X_NHAT') {
            const regexNhat = /([a-zA-ZàáãạảăắằẳẵặâấầẩẫậèéẹẻẽêềếểễệđìíĩỉịòóõọỏôốồổỗộơớờởỡợùúũụủưứừửữựỳỵỷỹýÀÁÃẠẢĂẮẰẲẴẶÂẤẦẨẪẬÈÉẸẺẼÊỀẾỂỄỆĐÌÍĨỈỊÒÓÕỌỎÔỐỒỔỖỘƠỚỜỞỠỢÙÚŨỤỦƯỨỪỬỮỰỲỴỶỸÝ]+\s+nhất)/i;
            if (regexNhat.test(text)) return kw;
        } else if (kw === 'Nhất') {
            const regexStandaloneNhat = /(?<=^|[\s.,!?;:"'\(\[\{>\-])(nhất)(?=[\s.,!?;:"'\)\]\}<\-]?|$)/i;
            if (regexStandaloneNhat.test(text)) return kw;
        } else {
            const escapedKw = escapeRegExp(kw);
            const regex = new RegExp(`(?<=^|[\\s.,!?;:"'\\(\\[\\{>\\-])(${escapedKw})(?=[\\s.,!?;:"'\\)\\]\\}<\\-]|$)`, 'i');
            if (regex.test(text)) return kw;
        }
    }
    return false;
}

async function test() {
    const kws = [...keywordsData.group1, ...keywordsData.group2a, ...keywordsData.group2b, 'X_NHAT'];
    const conn = await mysql.createConnection(dbConfig);
    const [rows] = await conn.query('SELECT * FROM fs_news WHERE id=10237');
    const row = rows[0];
    
    console.log("Title Match:", textMatchesKeywords(row.title, kws));
    console.log("Summary Match:", textMatchesKeywords(row.summary, kws));
    console.log("Content Match:", textMatchesKeywords(row.content, kws));
    conn.end();
}
test();
