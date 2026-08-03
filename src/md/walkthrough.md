# Hướng dẫn Khởi chạy Hệ thống AI OCR

Tôi đã hoàn tất việc lập trình toàn bộ hệ thống AI quét chữ trên ảnh để dò lỗi chính tả và từ khóa vi phạm. Bây giờ, bạn có 2 nút "🤖 AI Quét ảnh này" ở từng ảnh và nút "🤖 AI Quét tất cả" ở tiêu đề bài viết.

Đặc biệt, hệ thống AI giờ đây đã được **tích hợp 100% vào trong NodeJS** thông qua thư viện Playwright và API của Google Translate!

## 1. Khởi chạy Hệ thống

Bạn **không cần** phải chạy thêm bất kỳ máy chủ Python nào như phiên bản cũ. Trí tuệ nhân tạo sẽ tự động khởi động song song với dự án chính của bạn.

Mở Terminal và chạy lệnh quen thuộc:
```bash
npm run dev
```

> [!NOTE]
> Hệ thống sẽ bật một trình duyệt (Playwright Browser) để giao tiếp với Google Translate. Nó sẽ mượn tính năng Dịch Ảnh của Google để móc chữ (OCR) ra một cách hoàn toàn miễn phí và cực kỳ chính xác!

## 2. Trải nghiệm trên Giao diện
1. Mở trang quản lý bài viết trên trình duyệt (`/list`).
2. Nhấn nút **"🤖 AI Quét tất cả"** ở góc phải trên cùng của một bài viết. Hoặc bạn có thể bấm "AI Quét ảnh này" ở từng bức ảnh rời rạc.
3. Giao diện sẽ hiển thị biểu tượng loading ở từng ảnh, gửi sang AI để đọc chữ, sau đó tự động dò qua bộ từ khóa cấm.
4. Nếu phát hiện vi phạm, ảnh sẽ lập tức bị bôi viền đỏ, tự động đánh dấu checkbox và lưu thẳng vào Database!
5. Với các lỗi sai, bạn có thể tự mình điều chỉnh trong bài viết gốc rồi nhấn nút **"Đã fix"** trên giao diện để đánh dấu là lỗi đã được xử lý.

## 3. Cấu hình
- Bạn có thể điều chỉnh các từ khóa bị cấm tại thư mục `keywords/`.
- Toàn bộ kết quả (thành công/lỗi) đều được lưu tại bảng `hungnm_image` trong Database để tiện cho việc thống kê và truy xuất sau này.
