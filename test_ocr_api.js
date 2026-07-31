const axios = require('axios');

async function testOcrApi() {
    console.log("🚀 Bắt đầu test API OCR tại http://localhost:8000/ocr");
    
    const apiUrl = 'http://localhost:8000/ocr';
    
    // Sử dụng một hình ảnh ví dụ (có thể thay thế bằng link ảnh thực tế của bạn)
    const testImageUrl = 'https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/release/2.7/doc/imgs/11.jpg';
    
    const payload = {
        image_url: testImageUrl
    };

    console.log(`\n📦 Payload gửi đi:\n${JSON.stringify(payload, null, 2)}`);
    console.log("\n⏳ Đang chờ phản hồi từ server OCR...");

    const startTime = Date.now();

    try {
        const response = await axios.post(apiUrl, payload, {
            headers: {
                'Content-Type': 'application/json'
            }
        });

        const endTime = Date.now();
        const latency = endTime - startTime;

        console.log(`\n✅ Call API thành công! (Thời gian phản hồi: ${latency}ms)`);
        console.log(`\n📥 Kết quả trả về (Response Data):`);
        console.log(JSON.stringify(response.data, null, 2));

        // Kiểm tra các trường dữ liệu quan trọng
        if (response.data.success) {
            console.log("\n🟢 Test Passed: Trường 'success' = true");
            if (response.data.boxes && Array.isArray(response.data.boxes)) {
                console.log(`🟢 Test Passed: API trả về ${response.data.boxes.length} text boxes.`);
            } else {
                console.log("🔴 Cảnh báo: API không trả về mảng 'boxes' như thiết kế mới.");
            }
        } else {
            console.log("\n🔴 Test Failed: Trường 'success' = false");
        }

    } catch (error) {
        console.error("\n❌ Lỗi khi gọi API OCR:");
        if (error.response) {
            // Lỗi do server trả về status code khác 2xx
            console.error(`- Status Code: ${error.response.status}`);
            console.error(`- Data: ${JSON.stringify(error.response.data, null, 2)}`);
        } else if (error.request) {
            // Lỗi không nhận được phản hồi (vd: server chưa bật)
            console.error("- Không thể kết nối tới server. Hãy chắc chắn rằng bạn đã chạy 'python main.py'.");
        } else {
            // Lỗi thiết lập request
            console.error(`- Chi tiết: ${error.message}`);
        }
    }
}

testOcrApi();
