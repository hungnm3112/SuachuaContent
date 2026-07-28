const { CheerioCrawler, Dataset } = require('crawlee');

async function crawlWebsite(targetDomain) {
    console.log(`Bắt đầu quét URLs cho domain: ${targetDomain}`);
    
    // Khởi tạo CheerioCrawler (rất nhanh, phù hợp quét web tĩnh/ít JS)
    const crawler = new CheerioCrawler({
        // Giới hạn số lượng trang nếu web quá lớn, có thể tăng lên hoặc comment lại
        // maxRequestsPerCrawl: 5000, 
        
        async requestHandler({ request, enqueueLinks, $, log }) {
            log.info(`Đang quét: ${request.loadedUrl}`);
            
            // Tìm tất cả các link trên trang (cùng domain) và đưa vào hàng đợi để quét tiếp
            await enqueueLinks({
                strategy: 'same-domain',
            });
            
            // Lưu URL và Title vào Dataset mặc định
            await Dataset.pushData({
                url: request.loadedUrl,
                title: $('title').text() || 'No title',
            });
        },
        
        // Xử lý khi có lỗi xảy ra với một trang
        failedRequestHandler({ request, log }) {
            log.error(`Lỗi khi quét: ${request.url}`);
        },
    });

    // Bắt đầu chạy crawler
    await crawler.run([targetDomain]);
    
    console.log('Quét hoàn tất! Đang xuất dữ liệu ra file...');

    // Lấy dữ liệu và xuất ra file CSV, JSON
    const dataset = await Dataset.open();
    await dataset.exportToCSV('danh_sach_url');
    await dataset.exportToJSON('danh_sach_url');
    
    console.log('Đã lưu file thành công tại thư mục storage của dự án:');
    console.log('- Mở file CSV tại: ./storage/key_value_stores/default/danh_sach_url.csv');
}

// Chạy script. Lấy domain từ tham số truyền vào khi gọi lệnh
const domain = process.argv[2];

if (!domain) {
    console.error('Vui lòng nhập domain! \nVí dụ: node crawl_urls.js https://domaincuaban.com');
    process.exit(1);
}

crawlWebsite(domain).catch(console.error);
