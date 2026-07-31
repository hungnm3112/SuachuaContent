const { chromium } = require('playwright');
const axios = require('axios');
const path = require('path');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class GoogleOcrService {
    constructor() {
        this.browser = null;
        this.context = null;
        this.page = null;
        this.isProcessing = false;
        this.processQueue = [];
    }

    async init() {
        if (this.browser) return;
        
        console.log("🚀 [GoogleOcrService] Đang khởi tạo Playwright Browser...");
        this.browser = await chromium.launch({ 
            headless: false, // BẮT BUỘC phải là false để OS cho phép đọc/ghi Clipboard
            args: ['--disable-blink-features=AutomationControlled']
        }); 
        
        this.context = await this.browser.newContext({
            locale: 'vi-VN',
            permissions: ['clipboard-read', 'clipboard-write']
        });
        
        this.page = await this.context.newPage();
        console.log("✅ [GoogleOcrService] Đã sẵn sàng OCR!");
    }

    async acquireLock() {
        return new Promise(resolve => {
            if (!this.isProcessing) {
                this.isProcessing = true;
                resolve();
            } else {
                this.processQueue.push(resolve);
            }
        });
    }

    releaseLock() {
        if (this.processQueue.length > 0) {
            const next = this.processQueue.shift();
            next();
        } else {
            this.isProcessing = false;
        }
    }

    async extractText(imageUrl) {
        // Đợi đến lượt (hàng đợi Mutex)
        await this.acquireLock();
        
        try {
            console.log(`[GoogleOcrService] Đang xử lý ảnh: ${imageUrl}`);
            
            // 1. Download ảnh về Buffer trực tiếp (không lưu file)
            const response = await axios.get(imageUrl, {
                responseType: 'arraybuffer',
                timeout: 15000
            });
            const buffer = Buffer.from(response.data);
            const base64Data = buffer.toString('base64');
            
            // Lấy mimeType
            let mimeType = 'image/png'; // ClipboardItem thường xử lý tốt nhất khi ép về image/png

            // 2. Mở Google Translate
            await this.page.goto('https://translate.google.com/?sl=vi&tl=vi&op=images', { waitUntil: 'domcontentloaded' });
            await sleep(2000); 
            
            // 3. Bơm ảnh vào Clipboard
            await this.page.evaluate(async ({ base64, mimeType }) => {
                const response = await fetch(`data:${mimeType};base64,${base64}`);
                const blob = await response.blob();
                const item = new ClipboardItem({ [blob.type]: blob });
                await navigator.clipboard.write([item]);
            }, { base64: base64Data, mimeType });

            // 4. Paste ảnh
            await this.page.keyboard.press('Control+V');
            await sleep(4000);

            // 5. Kiểm tra lỗi tệp
            const hasError = await this.page.evaluate(() => {
                const bodyText = document.body.innerText;
                return bodyText.includes('Không thể dịch định dạng tệp này') || bodyText.includes('Can\'t translate this file format');
            });
            
            if (hasError) {
                throw new Error("Google Translate từ chối định dạng tệp này.");
            }

            // 6. Bật chế độ hiển thị bản gốc
            try {
                await this.page.evaluate(() => {
                    const elements = Array.from(document.querySelectorAll('button, span, div[role="button"], div[role="switch"]'));
                    const originalToggle = elements.find(el => {
                        const txt = el.innerText ? el.innerText.trim() : '';
                        return txt === 'Hiện bản gốc' || txt === 'Hiển thị văn bản gốc' || txt === 'Show original text';
                    });
                    if (originalToggle) originalToggle.click();
                });
                await sleep(1000);
            } catch (e) {}

            // 7. Chờ nút copy
            let copyBtn;
            try {
                copyBtn = await this.page.waitForSelector('button:has-text("Sao chép văn bản"), button:has-text("Copy text")', { state: 'visible', timeout: 15000 });
            } catch (e) {
                throw new Error("Không tìm thấy nút Sao chép văn bản. Ảnh có thể tải lên thất bại hoặc không có chữ.");
            }

            await copyBtn.click();
            await sleep(1000);

            // 8. Đọc text
            const extractedText = await this.page.evaluate(async () => {
                try {
                    return await navigator.clipboard.readText();
                } catch (err) {
                    return "";
                }
            });

            if (!extractedText || extractedText.trim() === '') {
                throw new Error("Lấy text từ bộ nhớ tạm thất bại hoặc ảnh không có chữ.");
            }

            const finalResult = extractedText.trim();
            console.log(`[GoogleOcrService] Xử lý thành công: ${finalResult.substring(0, 50).replace(/\\n/g, ' ')}...`);
            return finalResult;
            
        } catch (error) {
            console.error(`[GoogleOcrService] Lỗi OCR: ${error.message}`);
            throw error;
        } finally {
            // Mở khoá cho request tiếp theo
            this.releaseLock();
        }
    }
}

module.exports = new GoogleOcrService();
