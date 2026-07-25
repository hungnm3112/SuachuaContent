# MÔ TẢ LOGIC - SUACHUA CONTENT CHECKER

Dự án này là một công cụ (Content Checker) được viết bằng Node.js (Express), có nhiệm vụ rà soát, kiểm tra nội dung các bài đăng (tin tức) từ cơ sở dữ liệu MySQL nhằm phát hiện các "từ khóa cấm" hoặc "từ khóa nhạy cảm" trong quảng cáo (ví dụ: nhất, số 1, vô địch...).

## 1. Cấu trúc thư mục và các file quan trọng

- **`package.json` (Root)**: Chứa các script hỗ trợ chạy dự án (ví dụ: `npm run dev` để khởi chạy server).
- **`server/package.json`**: Quản lý các thư viện backend (như `express`, `mysql2`, `ejs`, `exceljs`, `he`).
- **`keywords.json`**: Cơ sở dữ liệu từ khóa. Các từ khóa được chia làm 3 nhóm chính:
  - `group1`: Cấm tuyệt đối (Có trong luật) (VD: Nhất, Số 1, Top 1).
  - `group2a`: Đã có case/phân tích vi phạm.
  - `group2b`: Rủi ro theo nguyên tắc.
- **`server/index.js`**: File logic chính (Entry point), chứa logic kết nối cơ sở dữ liệu, xử lý lọc từ khóa, và phục vụ API/Giao diện.
- **`server/views/index.ejs`**: Template giao diện người dùng hiển thị trang chủ.
- **`server/test_filter.js`**: File test nhỏ dùng để thử nghiệm biểu thức chính quy (Regex) với các từ khóa để đảm bảo độ chính xác.

## 2. Logic Nhận Diện Từ Khóa (Core Logic)

Hệ thống sử dụng các biểu thức chính quy (Regex) trong Javascript để tìm kiếm từ khóa với độ chính xác cao (tránh nhận diện nhầm từ).
- **Trường hợp từ khóa thường**: Sử dụng Lookbehind và Lookahead `(?<=^|[\s.,!?;:"'\(\[\{>\-])(keyword)(?=[\s.,!?;:"'\)\]\}<\-]|$)` để chắc chắn từ khóa đứng độc lập, không bị lẫn vào trong một từ khác (boundary check).
- **Trường hợp từ "Nhất"**: Xử lý riêng tương tự để bóc tách từ "nhất" đứng riêng lẻ.
- **Trường hợp đặc biệt `X_NHAT`**: Đây là một cờ (flag) đặc biệt tự động được thêm vào nhóm 1. Hệ thống dùng Regex `([a-zA-Zàáã...]+\s+nhất)` để quét tất cả các từ đi liền với chữ "nhất" (Ví dụ: nhanh nhất, rẻ nhất, uy tín nhất) bằng cách ghép các ký tự alphabet tiếng Việt.
- **Sắp xếp ưu tiên**: Các từ khóa dài hơn sẽ được ưu tiên nhận diện trước để tránh việc highlight bị lồng nhau (Ví dụ: ưu tiên "tốt nhất" thay vì "nhất").

## 3. Luồng hoạt động chính (Workflows)

### 3.1. Giao diện trang chủ (Route `/`)
- Nhận Query params từ người dùng: `page` (trang hiện tại), `keyword` (lọc theo 1 từ khóa cụ thể), `group` (lọc theo một nhóm từ).
- **Chiến lược Chunking (Tối ưu hóa)**: 
  - Do việc chạy Regex trên lượng lớn text cực kỳ nặng và MySQL không hỗ trợ Regex tiếng Việt phức tạp, hệ thống dùng chiến lược lọc 2 lớp.
  - *Lớp 1 (SQL)*: Dùng mệnh đề `LIKE '%keyword%'` trên 3 cột `title`, `summary`, `content` để lấy nhanh các bài "có khả năng" vi phạm. Lấy từng chunk (100 bài/lần).
  - *Lớp 2 (Node.js)*: Chạy qua các hàm Regex chính xác (`textMatchesKeywords`) để kiểm tra lại chunk đó. Nếu đủ 10 bài (limit/trang) thì dừng lại, nếu chưa đủ thì kéo tiếp chunk 100 bài tiếp theo từ DB.
- **Hiển thị (Rendering)**:
  - Sinh ra các *Snippets* (trích xuất khoảng 40 ký tự trước và sau đoạn text chứa từ khóa) bằng hàm `extractMatchSnippets` để show nhanh lỗi cho user thấy.
  - Bôi vàng (`<span class="highlight">`) vị trí từ khóa nhờ hàm `highlightText`.
  - Cung cấp tính năng Text Fragment (`#:~:text=...`) vào URL để khi click vào lỗi, trình duyệt tự động scroll và highlight đoạn lỗi trong bài viết gốc.

### 3.2. Xuất dữ liệu Excel (Route `/export`)
- Áp dụng các bộ lọc (`keyword`, `group`) giống hệt trang chủ.
- Lặp lấy toàn bộ dữ liệu vi phạm (vẫn dùng kỹ thuật Chunking 200 rows/lần để tránh ngốn RAM).
- Sử dụng thư viện `exceljs` để sinh file Excel báo cáo:
  - Cột chứa thông tin bài viết (ID, Danh mục, Tiêu đề, Ngày tạo).
  - Cột chứa URL trỏ tới bài viết gốc và URL trỏ tới trang Admin (`admin_suachualaptop3fwA`) để sửa.
  - Dưới mỗi bài viết, sinh ra các "dòng con" mô tả chính xác những câu chữ bị lỗi (snippet) có trong `summary` và `content`, chữ vi phạm sẽ được tô màu đỏ (Rich Text).

## 4. Các Hàm Tiện Ích Trọng Tâm
- `textMatchesKeywords(text, keywords)`: Trả về boolean, dùng để check xem chuỗi có vi phạm hay không.
- `highlightText(text, keywords)`: Dùng để làm nổi bật từ khóa trong chuỗi (trả về HTML).
- `extractMatchSnippets(htmlText, keywords)`: Hàm phân tích, loại bỏ thẻ HTML gốc bằng `he.decode`, tìm vị trí từ khóa vi phạm và cắt lấy text xung quanh để hiển thị preview.
