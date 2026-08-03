# MÔ TẢ LOGIC - SUACHUA CONTENT CHECKER

Dự án này là một công cụ (Content Checker) được viết bằng Node.js (Express), có nhiệm vụ rà soát, kiểm tra nội dung các bài đăng (tin tức) từ cơ sở dữ liệu để phát hiện các "từ khóa cấm" hoặc "từ khóa nhạy cảm" (ví dụ: nhất, số 1, vô địch, hoặc các địa điểm). Công cụ còn tích hợp AI (Gemini) và OCR để tự động sửa lỗi text và nhận diện chữ trên hình ảnh.

## 1. Cấu trúc thư mục và các file quan trọng

- **`src/app.js` & `src/server.js`**: Điểm khởi chạy của ứng dụng, khởi tạo Express và kết nối cơ sở dữ liệu.
- **`src/routes/index.js`**: Khai báo tất cả các API và định tuyến (routes) cho các luồng như Scan, Export, AI, Live Check, Image List.
- **`src/controllers/`**: Chứa logic điều hướng cho từng tính năng:
  - `ScanController.js`: Quét và hiển thị bài viết vi phạm (trang chủ).
  - `ExportController.js`: Xuất danh sách vi phạm ra Excel.
  - `ListController.js`: Quản lý danh sách hình ảnh và lỗi trên hình ảnh (OCR).
  - `LiveCheckController.js`: Quét trực tiếp nội dung đang nhập.
  - `AiController.js`: Xử lý luồng tự động sửa nội dung bằng AI.
- **`src/models/`**:
  - `RuleSetModel.js`: Chịu trách nhiệm nạp bộ từ khóa từ file Excel (`Lọc từ khóa _Nhất, Hàng Đầu_.xlsx`) và file JSON (`keywords-address.json`), sau đó biên dịch chúng thành các biểu thức chính quy (Regex).
  - `ArticleModel.js`, `ImageModel.js`, `ImageErrorModel.js`: Tương tác với Database.
- **`src/utils/textHelper.js`**: Chứa các hàm tiện ích cốt lõi để xử lý văn bản, Regex, trích xuất đoạn văn (snippet) và thay thế an toàn trên mã HTML.
- **`src/services/`**: Các dịch vụ tích hợp bên ngoài như `GeminiService` (AI tạo text), `GoogleOcrService` (quét chữ trên ảnh), và `AiJobService` (chạy tiến trình AI tự động dưới nền).
- **`keywords/`**: Thư mục chứa cơ sở dữ liệu từ khóa gốc.

## 2. Logic Nhận Diện Từ Khóa (Core Logic)

Hệ thống sử dụng biểu thức chính quy (Regex) kết hợp với các bộ quy tắc để tìm kiếm chính xác:
- **Xây dựng Regex linh hoạt (Entity Tolerant)**: Hệ thống sinh Regex bằng `createEntityTolerantPatternString`, có khả năng nhận diện từ khóa kể cả khi xen giữa chúng là các HTML entity (như `&nbsp;`, `&#160;`).
- **Kiểm tra ranh giới từ (Boundary check)**: Sử dụng Lookbehind và Lookahead `(?<=^|[\s.,!?;:"'\(\[\{>\-])(?:keyword)(?=[\s.,!?;:"'\)\]\}<\-]|$)` để chắc chắn từ khóa đứng độc lập, không bị lẫn vào một từ khác.
- **Bộ quy tắc (Rule Sets)**:
  - **Rule Set 1 (Excel)**: Tải từ file Excel các cặp (Từ khóa -> Từ thay thế). Nếu từ thay thế là "BỎ QUA", hệ thống sẽ đưa vào danh sách bỏ qua (Ignore Rules).
  - **Rule Set 2 (JSON)**: Tải danh sách địa điểm/khu vực.
- **Sắp xếp ưu tiên**: Các từ khóa dài hơn sẽ được ưu tiên nhận diện và thay thế trước (sắp xếp giảm dần theo độ dài).

## 3. Các luồng hoạt động chính (Workflows)

### 3.1. Quét lỗi bài viết (Route `/` - `ScanController`)
- **Chiến lược Chunking**: Lấy dữ liệu từ DB theo từng chunk nhỏ (ví dụ 200 bài/lần) để tránh ngốn RAM.
- **Lọc (Filtering)**: Chạy qua hàm `textMatchesKeywords` để check trên `title`, `summary`, và `content`. Bỏ qua các bài viết rơi vào ngoại lệ (ví dụ: title chứa "thông báo", "khai trương").
- **Hiển thị (Rendering)**:
  - Bôi vàng vị trí lỗi bằng `highlightText`.
  - Sinh ra các đoạn trích dẫn (Snippets) xung quanh từ lỗi bằng `extractMatchSnippets`.
  - Tạo Text Fragment url (`#:~:text=...`) để tự động cuộn đến vị trí lỗi trên trang đích.

### 3.2. Xuất báo cáo Excel (Route `/export` - `ExportController`)
- Vẫn dùng Chunking để quét toàn bộ dữ liệu.
- Sử dụng thư viện `exceljs` để tạo file Excel báo cáo chi tiết: ID, Tiêu đề, link bài, link Admin, và các đoạn mã lỗi (được highlight đỏ nhờ Rich Text của Excel).

### 3.3. Tự động sửa lỗi bằng AI (Route `/ai-*` - `AiController` & `AiJobService`)
- Ứng dụng tích hợp Gemini AI để sinh ra các đoạn nội dung an toàn nhằm thay thế cho nội dung vi phạm.
- Có khả năng chạy hàng loạt dưới nền thông qua `AiJobService`, áp dụng trực tiếp kết quả thay thế an toàn vào Database (`replaceAllInHTML` giữ nguyên cấu trúc HTML).

### 3.4. Nhận diện chữ trên ảnh (Route `/list` - `ListController` & `GoogleOcrService`)
- Tải danh sách hình ảnh đính kèm bài viết.
- Dùng Google Cloud Vision (OCR) để đọc chữ trên ảnh và đối chiếu với bộ từ khóa. Đánh dấu lỗi (ImageError) nếu chữ trên ảnh vi phạm.

## 4. Các Hàm Tiện Ích Trọng Tâm (trong `textHelper.js`)
- `textMatchesKeywords(htmlText, ruleSet)`: Kiểm tra chuỗi có chứa bất kỳ từ khóa nào hay không.
- `highlightText(text, ruleSet)`: Bao bọc từ khóa vi phạm bằng thẻ `<span class="highlight">`.
- `extractMatchSnippets(htmlText, ruleSet)`: Loại bỏ thẻ HTML thừa, cắt lấy 150 ký tự xung quanh từ khóa để preview cho User.
- `extractRawHtmlSnippets(htmlText, ruleSet)`: Tìm từ khóa và lấy ra trọn vẹn khối HTML chứa nó (thường đến thẻ `<p>` hoặc `<div>` gần nhất) để cung cấp ngữ cảnh đầy đủ cho AI.
- `buildMap(html)` & `replaceAllInHTML()`: Giải mã các thẻ HTML thành text thuần để Regex tìm kiếm chính xác, sau đó dựa vào map vị trí để thay thế từ khóa trực tiếp trên chuỗi HTML gốc mà không làm mất cấu trúc DOM.
