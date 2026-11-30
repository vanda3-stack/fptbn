FSP STUDENT GROWTH 3.0 — ĐĂNG NHẬP MAIL FE

1. Admin cập nhật database bằng node scripts/student-growth-db.mjs --init. Tại /admin > Student Growth, chọn giáo viên FE và phân lớp giảng dạy (GVBM), lớp chủ nhiệm (GVCN), các khối được xem tổng hợp (khối trưởng).
2. Cập nhật thư mục extension đã nạp; tại chrome://extensions bấm Reload rồi tải lại FSP. Gói 3.0 chỉ cần cập nhật một lần để có đăng nhập FE và tự đồng bộ danh sách.
3. Mở popup: địa chỉ https://fptbnmonitor.online/student-growth, email @fe.edu.vn và mật khẩu tài khoản giáo viên Monitor hiện có. Không dùng mật khẩu Outlook nếu khác mật khẩu Monitor. Cấp quyền truy cập tên miền khi Chrome hỏi.
4. Mở tuần FSP và gửi lịch. Các tiết chưa được Admin phân lớp sẽ được bỏ qua. Mở tiết để ghi nhận HS cần chú ý, nhập minh chứng và lưu.

Khi GVCN thêm HS trên website, phiếu đang mở trên FSP tự kiểm tra danh sách khoảng 20 giây; mở lại tiết hoặc trở lại tab cũng kiểm tra. Nhận xét đang nhập được giữ khi bổ sung HS mới. Nếu HS ngừng theo dõi hoặc quyền bị thu hồi, em đó bị gỡ khỏi phiếu. Trình duyệt có thể trì hoãn đồng hồ ở tab nền.

Popup chỉ lưu mã phiên do máy chủ cấp, không lưu mật khẩu FE. Phiên extension tối đa 7 ngày; cần đăng nhập lại sau khi hết hạn, đổi mật khẩu hoặc bị khóa. Mỗi yêu cầu kiểm tra lại lớp được phân quyền trên máy chủ. Nút Đăng xuất thu hồi phiên hiện tại.

GVCN đọc báo cáo của lớp chủ nhiệm ở /student-growth; khối trưởng đọc tổng hợp trong các khối được Admin cấp. Dữ liệu lưu MySQL trên VPS, không ghi ngược điểm danh FSP. Phiếu DEMO cũ vẫn riêng trong trình duyệt và không nhập vào dữ liệu thật.
