const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const TAR_FILE = 'user.admin.suachua.tar.gz';
const SQL_FILE_IN_TAR = 'backup/suachua_thang.sql';
const SQL_FILE_EXTRACTED = path.join(__dirname, 'backup', 'suachua_thang.sql');

// Lấy cấu hình DB từ file .env
const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_USER = process.env.DB_USER || 'root';
const DB_PASS = process.env.DB_PASS || '';
const DB_PORT = process.env.DB_PORT || 3306;
const DB_NAME = process.env.DB_NAME || 'suachua_thang';

// Tự động tìm đường dẫn MySQL (Ưu tiên XAMPP)
const xamppMysqlPath = 'C:\\xampp\\mysql\\bin\\mysql.exe';
const mysqlCmd = fs.existsSync(xamppMysqlPath) ? `"${xamppMysqlPath}"` : 'mysql';

async function restoreDatabase() {
    console.log('==========================================');
    console.log('      BẮT ĐẦU TIẾN TRÌNH RESTORE DB');
    console.log('==========================================');
    
    try {
        // BƯỚC 1: Giải nén file SQL từ cục tar.gz
        console.log(`\n[1/3] Đang giải nén file ${TAR_FILE}...`);
        if (!fs.existsSync(TAR_FILE)) {
            throw new Error(`Không tìm thấy file ${TAR_FILE} trong thư mục gốc!`);
        }
        
        // Sử dụng công cụ tar mặc định của Windows 10
        execSync(`tar -zxvf ${TAR_FILE} ${SQL_FILE_IN_TAR}`, { stdio: 'pipe' });
        console.log('✅ Giải nén thành công!');

        // Chuẩn bị các tham số cho lệnh MySQL
        const passArg = DB_PASS ? `-p"${DB_PASS}"` : '';
        const portArg = `-P ${DB_PORT}`;
        const hostArg = `-h ${DB_HOST}`;
        const userArg = `-u ${DB_USER}`;

        // BƯỚC 2: Khởi tạo Database nếu chưa tồn tại
        console.log(`\n[2/3] Đang khởi tạo Database '${DB_NAME}'...`);
        const createDbCmd = `${mysqlCmd} ${hostArg} ${userArg} ${passArg} ${portArg} -e "CREATE DATABASE IF NOT EXISTS ${DB_NAME} DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;"`;
        
        execSync(createDbCmd, { stdio: 'pipe' });
        console.log('✅ Khởi tạo Database thành công!');

        // BƯỚC 3: Import dữ liệu
        console.log(`\n[3/3] Đang nạp dữ liệu từ file SQL vào Database (vui lòng đợi vài phút)...`);
        if (!fs.existsSync(SQL_FILE_EXTRACTED)) {
             throw new Error(`Không tìm thấy file SQL đã giải nén tại ${SQL_FILE_EXTRACTED}`);
        }

        // Sử dụng cmd /c để hỗ trợ toán tử pipe (<) trong Windows
        const importCmd = `cmd /c "${mysqlCmd} ${hostArg} ${userArg} ${passArg} ${portArg} ${DB_NAME} < ${SQL_FILE_EXTRACTED}"`;
        execSync(importCmd, { stdio: 'inherit' });
        
        console.log('\n✅ Nạp dữ liệu hoàn tất!');
        console.log('==========================================');
        console.log(' RESTORE THÀNH CÔNG! HỆ THỐNG ĐÃ SẴN SÀNG');
        console.log('==========================================');
        
    } catch (error) {
        console.error('\n❌ LỖI TRONG QUÁ TRÌNH RESTORE:');
        if (error.stderr) {
            console.error(error.stderr.toString());
        } else {
            console.error(error.message);
        }
    }
}

restoreDatabase();
