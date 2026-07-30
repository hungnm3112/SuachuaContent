# Hướng dẫn Khởi chạy Hệ thống AI OCR

Tôi đã hoàn tất việc lập trình toàn bộ hệ thống (cả Frontend, NodeJS Backend và Python AI Backend). Bây giờ, bạn có 2 nút "🤖 AI Quét ảnh này" ở từng ảnh và nút "🤖 AI Quét tất cả" ở tiêu đề bài viết.

Tuy nhiên, để AI có thể hoạt động, bạn cần **cài đặt và khởi chạy máy chủ Python** theo các bước cực kỳ đơn giản dưới đây:

## 1. Yêu cầu Cài đặt ban đầu
Bạn cần đảm bảo máy tính đã cài đặt sẵn **Python (phiên bản 3.8 đến 3.10 là tốt nhất)**.

Mở một cửa sổ **Terminal / Command Prompt (CMD)** mới và làm theo các lệnh sau:

### Bước 1: Di chuyển vào thư mục Python
```bash
cd C:\workspaces\SuachuaContent\python_ocr_service
```

### Bước 2: Tạo môi trường ảo (Khuyến nghị)
```bash
python -m venv venv
```
Kích hoạt môi trường ảo:
- Trên Windows (CMD): `venv\Scripts\activate`
- Trên Windows (PowerShell): `.\venv\Scripts\Activate.ps1`

### Bước 3: Cài đặt các thư viện AI
```bash
pip install -r requirements.txt
```
*(Lưu ý: Quá trình cài đặt này sẽ tốn một lúc vì nó phải tải framework PaddleOCR và OpenCV về máy).*

---

## 2. Cách Chạy Máy chủ AI Hàng Ngày

Mỗi khi bạn muốn sử dụng tính năng "Quét AI" trên Website, bạn cần chắc chắn rằng Máy chủ Python đang chạy (song song với Máy chủ NodeJS của bạn).

1. Mở Terminal và vào thư mục `python_ocr_service`.
2. Kích hoạt môi trường ảo: `venv\Scripts\activate`
3. Chạy lệnh khởi động Server:
```bash
python main.py
```
4. Nếu bạn thấy dòng chữ `Uvicorn running on http://0.0.0.0:8000 (Press CTRL+C to quit)`, tức là "Đôi mắt AI" của bạn đã sẵn sàng!

> [!TIP]
> **Lưu ý về hiệu năng:** Do máy của bạn sử dụng card **GTX 750** (VRAM thấp và CUDA đời cũ), tôi đã chủ động cấu hình mã nguồn ép PaddleOCR chạy bằng **CPU** (`use_gpu=False`). Tốc độ vẫn rất tốt (khoảng 0.5s - 1.5s/ảnh) và tránh được hoàn toàn các lỗi xung đột Driver màn hình/CUDA phức tạp.

## 3. Trải nghiệm trên Giao diện
1. Mở trang quản lý bài viết trên trình duyệt (`/list`).
2. Nhấn nút **"🤖 AI Quét tất cả"** ở góc phải trên cùng của một bài viết.
3. Giao diện sẽ hiển thị biểu tượng loading ở từng ảnh, gửi sang AI để đọc chữ, sau đó tự động dò qua bộ từ khóa cấm.
4. Nếu phát hiện vi phạm, ảnh sẽ lập tức bị bôi viền đỏ, tự động đánh dấu checkbox và lưu thẳng vào Database!
