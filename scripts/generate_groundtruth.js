const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const pool = require('../src/config/database');

const FRAMES_DIR = path.join(__dirname, '../python_ocr_service/eval/frames');
const OUTPUT_JSONL = path.join(__dirname, '../python_ocr_service/eval/groundtruth.jsonl');
const MAX_IMAGES = 200;

// Ensure directories exist
if (!fs.existsSync(FRAMES_DIR)) {
    fs.mkdirSync(FRAMES_DIR, { recursive: true });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function downloadImage(url, filepath) {
    if (fs.existsSync(filepath)) return; // Skip if already downloaded
    try {
        const response = await axios({
            url,
            responseType: 'stream',
            timeout: 10000,
        });
        return new Promise((resolve, reject) => {
            const writer = fs.createWriteStream(filepath);
            response.data.pipe(writer);
            writer.on('finish', resolve);
            writer.on('error', reject);
        });
    } catch (e) {
        console.error(`❌ Lỗi tải ảnh ${url}: ${e.message}`);
    }
}

async function extractTextFromImage(page, imagePath) {
    console.log(`⏳ Đang xử lý: ${path.basename(imagePath)}`);
    
    await page.goto('https://translate.google.com/?sl=vi&tl=vi&op=images', { waitUntil: 'domcontentloaded' });
    
    // Chờ trang lên hẳn
    await sleep(2000);

    const fs = require('fs');
    const ext = path.extname(imagePath).toLowerCase();
    let mimeType = 'image/png'; // ClipboardItem thường chỉ hỗ trợ tốt image/png trên trình duyệt
    const base64Data = fs.readFileSync(imagePath).toString('base64');

    // 1. Viết ảnh vào bộ nhớ tạm (Clipboard) của trình duyệt
    await page.evaluate(async ({ base64, mimeType }) => {
        const response = await fetch(`data:${mimeType};base64,${base64}`);
        const blob = await response.blob();
        
        // Tạo ClipboardItem và ghi vào clipboard
        const item = new ClipboardItem({ [blob.type]: blob });
        await navigator.clipboard.write([item]);
    }, { base64: base64Data, mimeType });

    // 2. Kích hoạt dán (Paste) vào trang web bằng phím tắt chuẩn
    // Phím tắt Ctrl+V (hoặc Cmd+V trên Mac) tạo ra luồng sự kiện hoàn toàn đáng tin cậy (isTrusted = true)
    await page.keyboard.press('Control+V');
    
    // Đợi 4 giây để Google Translate bắt đầu xử lý ảnh
    await sleep(4000);

    const hasError = await page.evaluate(() => {
        const bodyText = document.body.innerText;
        return bodyText.includes('Không thể dịch định dạng tệp này') || bodyText.includes('Can\'t translate this file format');
    });
    
    if (hasError) {
        throw new Error("Google Translate từ chối định dạng tệp này.");
    }

    // [FIX LỖI 1]: Ép Google hiển thị văn bản gốc để chặn tính năng tự động dịch
    try {
        await page.evaluate(() => {
            const elements = Array.from(document.querySelectorAll('button, span, div[role="button"], div[role="switch"]'));
            const originalToggle = elements.find(el => {
                const txt = el.innerText ? el.innerText.trim() : '';
                return txt === 'Hiện bản gốc' || txt === 'Hiển thị văn bản gốc' || txt === 'Show original text';
            });
            if (originalToggle) {
                originalToggle.click();
            }
        });
        // Đợi 1 giây để màn hình switch text trên ảnh về nguyên bản
        await sleep(1000);
    } catch (e) {
        // Bỏ qua nếu không click được (ảnh đã là bản gốc sẵn)
    }

    let copyBtn;
    try {
        // Tìm và chờ nút "Sao chép văn bản" xuất hiện (nghĩa là ảnh đã upload và OCR thành công)
        copyBtn = await page.waitForSelector('button:has-text("Sao chép văn bản"), button:has-text("Copy text")', { state: 'visible', timeout: 15000 });
    } catch (e) {
        throw new Error("Không tìm thấy nút Sao chép văn bản. Ảnh có thể tải lên thất bại hoặc không có chữ.");
    }

    // Click vào nút Copy
    await copyBtn.click();
    
    // Đợi 1 chút để Google Translate kịp đẩy chữ vào Clipboard
    await sleep(1000);

    // Đọc text trực tiếp từ Clipboard
    const extractedText = await page.evaluate(async () => {
        try {
            return await navigator.clipboard.readText();
        } catch (err) {
            return "";
        }
    });

    if (!extractedText || extractedText.trim() === '') {
        throw new Error("Lấy text từ bộ nhớ tạm thất bại hoặc ảnh không có chữ.");
    }

    return extractedText.trim();
}

async function main() {
    console.log("🚀 Khởi động quá trình tạo Groundtruth...");
    
    // 1. Fetch images from DB
    console.log("📥 Đang lấy danh sách ảnh từ Database...");
    const [rows] = await pool.query(`
        SELECT id, image_url 
        FROM hungnm_image 
        WHERE status = 'success' AND image_url IS NOT NULL 
        ORDER BY id DESC 
        LIMIT ?
    `, [MAX_IMAGES]);
    
    if (rows.length === 0) {
        console.log("❌ Không tìm thấy ảnh nào trong Database!");
        process.exit(1);
    }
    
    console.log(`✅ Lấy thành công ${rows.length} ảnh. Bắt đầu tải...`);
    
    // 2. Tải ảnh
    const imageRecords = [];
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const frameId = `frame_${String(i + 1).padStart(3, '0')}`;
        const ext = path.extname(row.image_url) || '.jpg';
        // Đảm bảo đuôi file hợp lệ
        const safeExt = ext.split('?')[0]; 
        const filename = `${frameId}${safeExt}`;
        const filepath = path.join(FRAMES_DIR, filename);
        
        await downloadImage(row.image_url, filepath);
        
        imageRecords.push({
            frame_id: frameId,
            image_path: `eval/frames/${filename}`,
            original_url: row.image_url,
            local_path: filepath
        });
    }
    
    console.log(`✅ Đã tải xong ${imageRecords.length} ảnh. Khởi động Playwright...`);
    
    // 3. Automation bằng Playwright
    const browser = await chromium.launch({ 
        headless: false,
        args: ['--disable-blink-features=AutomationControlled']
    }); 
    const context = await browser.newContext({
        locale: 'vi-VN', // Bắt buộc locale tiếng Việt để nút bấm dễ nhận diện
        permissions: ['clipboard-read', 'clipboard-write']
    });
    const page = await context.newPage();
    
    // Tạo stream ghi vào file jsonl
    const outStream = fs.createWriteStream(OUTPUT_JSONL, { flags: 'a' });
    
    for (let i = 0; i < imageRecords.length; i++) {
        const record = imageRecords[i];
        try {
            const rawText = await extractTextFromImage(page, record.local_path);
            
            const jsonLine = {
                frame_id: record.frame_id,
                image_path: record.image_path,
                original_url: record.original_url,
                raw_text: rawText,
                regions: { chyron: [] } // Template sẵn để người dùng tự điền sau
            };
            
            outStream.write(JSON.stringify(jsonLine) + '\n');
            console.log(`✅ Đã xử lý ${record.frame_id}:\n${rawText}\n----------------------------------`);
            
            // Delay 3 giây để tránh Google chặn
            await sleep(3000);
            
        } catch (e) {
            console.error(`❌ Lỗi khi xử lý ảnh ${record.frame_id}: ${e.message}`);
            console.error(`🛑 Script đang tạm dừng. Trình duyệt vẫn mở để bạn có thể tự thao tác hoặc kiểm tra lỗi (Nhấn Ctrl+C ở terminal để thoát hẳn).`);
            // Tạm dừng script vĩnh viễn (giữ nguyên trình duyệt) để người dùng debug
            await new Promise(() => {});
        }
    }
    
    outStream.end();
    await browser.close();
    console.log(`\n🎉 Hoàn thành! Groundtruth được lưu tại: ${OUTPUT_JSONL}`);
    console.log("👉 Lưu ý: Bạn cần mở file JSONL lên và tự chia các trường name/title vào mảng 'chyron' nhé!");
    process.exit(0);
}

main();
