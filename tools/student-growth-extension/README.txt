FSP STUDENT GROWTH 2.2 — KẾT NỐI FPTBN MONITOR

Thư mục này là bản extension tương thích với /student-growth, phát triển từ dự án FPTBN-Student-Growth hiện có. Không chứa mã truy cập hoặc dữ liệu học sinh thật.

1. Chrome > chrome://extensions > Developer mode > Load unpacked > chọn thư mục này chứa manifest.json. Nếu cập nhật thư mục extension đã nạp, bấm Reload tiện ích rồi tải lại FSP.
2. Quản trị triển khai /student-growth và kết nối database VPS theo docs/student-growth.md; cấp riêng mã giáo viên và danh sách lớp.
3. Mở popup extension, nhập https://fptbnmonitor.online/student-growth và mã giáo viên. Chrome sẽ hỏi quyền kết nối tên miền. Mã tiện ích có ở cuối popup; người quản trị cần đưa origin đó vào SG_EXTENSION_ORIGINS trên máy chủ.
4. Đăng nhập tài khoản FSP của chính bạn, mở tuần cần theo dõi; bấm Gửi lịch đến quản trị. Mở chi tiết tiết học để xem học sinh được phân quyền và lưu đánh giá. Sau đó bấm Làm mới trên website.

Dữ liệu gửi: thông tin tiết FSP đang hiển thị và ghi nhận HS bạn chủ động lưu; đến máy chủ đã cấu hình và được lưu trong database VPS của trường. Không gửi mật khẩu FSP, không chỉnh sửa điểm danh. Phiếu DEMO vẫn là dữ liệu giả lập cục bộ, không tự nhập vào nguồn thật.

Chưa có cập nhật tự động Chrome từ GitHub. Khi mã bộ đọc hoặc kết nối extension thay đổi, cần cập nhật gói trên từng máy. Thay đổi phần web được nhận khi mở lại trang sau khi máy chủ được triển khai.
