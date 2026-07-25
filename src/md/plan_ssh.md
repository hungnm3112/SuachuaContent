# Kế hoạch thực thi tải và restore file SQL qua SSH

Kế hoạch này hướng dẫn chi tiết các bước để tải file SQL (ví dụ: `fs_news.sql` hoặc `fs_news_safe.sql` mà bạn đang mở) từ máy tính cá nhân lên server và thực hiện restore dữ liệu thông qua kết nối SSH.

## Open Questions
- Cơ sở dữ liệu bạn đang sử dụng trên server là gì? (MySQL, MariaDB, PostgreSQL hay SQL Server?) *Kế hoạch dưới đây đang mặc định viết cho MySQL/MariaDB là phổ biến nhất.*
- Bạn đã có sẵn thông tin đăng nhập SSH và thông tin đăng nhập Database trên server chưa?
- File bạn muốn thực thi là `fs_news.sql` hay file `fs_news_safe.sql` (file mà bạn đang mở)?

## Các bước thực hiện

### 1. Chuẩn bị thông tin
Bạn cần đảm bảo đã có các thông tin sau:
- **Thông tin SSH**: Địa chỉ IP server, Username, Password (hoặc SSH Key), Port (thường là 22).
- **Thông tin Database**: Tên Database, Username DB, Password DB.

### 2. Tải file SQL lên Server (Upload)
Sử dụng công cụ `scp` trực tiếp trên cửa sổ dòng lệnh PowerShell của Windows.

**Lệnh thực hiện:**
```powershell
scp C:\workspaces\SuachuaContent\fs_news_safe.sql <ssh_user>@<server_ip>:/tmp/
```
*Lưu ý: Thay `<ssh_user>` và `<server_ip>` bằng thông tin thực tế của bạn. Lệnh này sẽ copy file vào thư mục `/tmp/` trên server.*

*(Ngoài ra, bạn cũng có thể sử dụng các phần mềm có giao diện như WinSCP hoặc FileZilla để kéo thả file lên server nếu không muốn dùng lệnh).*

### 3. Kết nối vào Server qua SSH
Sau khi tải file thành công, tiến hành SSH vào server.

**Lệnh thực hiện:**
```powershell
ssh <ssh_user>@<server_ip>
```
*(Nếu server dùng port khác 22, thêm cờ `-p <port>`)*

### 4. Restore file SQL vào Database
Khi đã đứng trên terminal của server, thực thi file SQL vào database.

**Đối với MySQL / MariaDB:**
```bash
mysql -u <db_user> -p <db_name> < /tmp/fs_news_safe.sql
```
Hệ thống sẽ yêu cầu bạn nhập mật khẩu của database (`<db_user>`). Sau khi nhập, quá trình restore sẽ diễn ra.

**Cách thay thế (Vào hẳn giao diện MySQL rồi chạy):**
```bash
mysql -u <db_user> -p
# Sau khi đăng nhập thành công vào mysql prompt:
mysql> USE <db_name>;
mysql> source /tmp/fs_news_safe.sql;
mysql> exit;
```

### 5. Dọn dẹp (Tùy chọn)
Sau khi restore thành công, bạn nên xóa file SQL trên server để giải phóng dung lượng và bảo mật.
```bash
rm /tmp/fs_news_safe.sql
```

## Verification Plan

### Kiểm tra thủ công (Manual Verification)
1. Đăng nhập vào database trên server: `mysql -u <db_user> -p <db_name>`
2. Chạy lệnh kiểm tra bảng: `SHOW TABLES LIKE '%fs_news%';`
3. Kiểm tra số lượng bản ghi xem đã import đầy đủ chưa: `SELECT COUNT(*) FROM fs_news;`
4. Truy vấn thử một vài dòng dữ liệu đầu tiên để đảm bảo phông chữ (hiển thị tiếng Việt) không bị lỗi: `SELECT * FROM fs_news LIMIT 5;`
