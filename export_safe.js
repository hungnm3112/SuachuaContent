const mysql = require('mysql2/promise');
const fs = require('fs');

async function main() {
    console.log("Đang kết nối CSDL để tạo file SQL an toàn...");
    const connection = await mysql.createConnection({
        host: '127.0.0.1',
        port: 3310,
        user: 'root',
        password: '',
        database: 'suachua_thang'
    });

    const [rows] = await connection.query('SELECT * FROM fs_news');
    console.log(`Đã lấy ${rows.length} bài viết. Đang bắt đầu ghi file fs_news_safe.sql...`);

    const writeStream = fs.createWriteStream('fs_news_safe.sql', { encoding: 'utf8' });
    
    // Thêm lệnh CREATE TABLE để tạo bảng mới nếu chưa có
    const [createTableRows] = await connection.query('SHOW CREATE TABLE fs_news');
    const createTableSql = createTableRows[0]['Create Table'];
    writeStream.write('DROP TABLE IF EXISTS `fs_news`;\n');
    writeStream.write(createTableSql + ';\n\n');
    
    let count = 0;
    for (const row of rows) {
        const columns = Object.keys(row).map(c => '`' + c + '`').join(', ');
        // Hàm connection.escape() sẽ tự động xử lý dấu nháy, ký tự đặc biệt, chống lỗi SQL
        const values = Object.values(row).map(v => connection.escape(v)).join(', ');
        
        const sql = `INSERT INTO \`fs_news\` (${columns}) VALUES (${values});\n`;
        writeStream.write(sql);
        
        count++;
        if (count % 1000 === 0) {
            console.log(`... đã ghi ${count} dòng.`);
        }
    }

    writeStream.end();
    console.log("HOÀN THÀNH! File fs_news_safe.sql đã được tạo thành công.");
    console.log("Bây giờ bạn có thể nén file này lại (.zip) và upload qua phpMyAdmin trên Server!");
    
    await connection.end();
}

main().catch(err => {
    console.error("Lỗi:", err);
    process.exit(1);
});
