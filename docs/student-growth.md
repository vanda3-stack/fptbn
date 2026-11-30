# Student Growth — học sinh cần chú ý

Trang `/student-growth` chạy chung Express với FPTBN Monitor. API riêng tại `/student-growth/api/*`; không đổi API, database và đăng nhập hiện tại của lớp học. Bản đầu dùng nguồn Google Sheets và định dạng ghi nhận của extension FSP từ dự án `vanda3-stack/FPTBN-Student-Growth`. Mã nguồn extension tương thích nằm trong `tools/student-growth-extension/`; thư mục extension gốc trên máy được giữ nguyên.

## Chức năng

- Tổng quan: học sinh trong bộ lọc, có tiến bộ, cần hỗ trợ thêm, chưa đủ dữ liệu; phân bố xu hướng và mức đánh giá.
- Hồ sơ: mã HS, tên, lớp, nội dung cần chú ý, mục tiêu, ưu tiên, trạng thái, email người phụ trách, ngày xem lại. Không tự chuyển sang “Đã ổn định”.
- Chi tiết: điểm trung bình hai kỳ, tỷ lệ ghi nhận tiến bộ, bao phủ tiết đã đồng bộ, diễn biến từng ngày, môn, giáo viên, nhận xét và thời điểm cập nhật.
- Báo cáo lớp; mở danh sách của lớp; lọc tên/mã/lớp/trạng thái, xu hướng, quá ngày xem lại, 7/14/30 ngày hoặc khoảng tùy chọn tối đa 366 ngày.
- Lịch sử ghi nhận và tiết học từ FSP. Xuất CSV có BOM cho tiếng Việt, chỉ xuất học sinh trong bộ lọc hiện tại; vô hiệu hóa công thức trong nội dung ô.
- Quản trị tạo/thu hồi mã giáo viên, giới hạn danh sách lớp. Giáo viên chỉ đọc HS đang theo dõi và gửi lịch/đánh giá trong các lớp được cấp; không được đọc báo cáo toàn trường.
- Minh họa dùng dữ liệu giả lập trong bộ nhớ, không ghi Google Sheets. Bản xuất minh họa có `MINH-HOA` trong tên tệp.

## Quy tắc tính

Ngày báo cáo là **ngày tiết học**, không phải ngày chỉnh sửa nhận xét. Mỗi cặp giáo viên–học sinh–tiết học có một điểm hiện hành; các lần sửa vẫn lưu nối tiếp trong nguồn, khi tính lấy bản cuối cùng. Các ghi nhận thiếu tiết, sai giáo viên hoặc mức đánh giá không hợp lệ không được tính và trang có thông báo chất lượng dữ liệu.

| Giá trị | Diễn giải |
| --- | --- |
| -1 | Cần hỗ trợ thêm |
| 0 | Chưa thay đổi |
| 1 | Tiến bộ nhẹ |
| 2 | Tiến bộ rõ |
| 9 | Chưa quan sát; thống kê riêng, loại khỏi điểm TB và tỷ lệ tích cực |

Kỳ so sánh liền trước có cùng số ngày, tính cả hai ngày đầu/cuối. Ví dụ 17–30/11 so với 03–16/11. Mỗi kỳ phải có ít nhất 2 ghi nhận hợp lệ trên ít nhất 2 ngày riêng biệt:

- Điểm TB tăng từ 0,5: Có tiến bộ.
- Điểm TB giảm từ 0,5: Cần hỗ trợ thêm.
- Chênh lệch còn lại: Chưa thay đổi rõ.
- Không đủ ghi nhận/ngày: Chưa đủ dữ liệu; không tự kết luận học sinh không tiến bộ.

Tỷ lệ ghi nhận tiến bộ là số ghi nhận mức 1/2 trên tổng mức -1/0/1/2, khác với tỷ lệ học sinh có xu hướng tiến bộ. Bao phủ = số tiết có ghi nhận của học sinh / số tiết của lớp hiện tại đã đồng bộ trong kỳ, bao gồm mức 9. Chỉ phản ánh lịch đã gửi, không suy ra vắng học hay toàn bộ lịch nhà trường. Thời gian hiển thị theo Việt Nam. Ngày xem lại quá hạn tính đến hôm nay, dù đang xem báo cáo một kỳ quá khứ.

Đây là tín hiệu từ quan sát của giáo viên. Người phụ trách cần xem mục tiêu và minh chứng, đặc biệt khi hai kỳ có giáo viên hoặc môn học khác nhau. Ngưỡng ±0,5 là quy tắc của phiên bản này, chưa có màn hình cấu hình riêng.

## Kết nối dữ liệu thật

1. Dùng Google Sheets đã chuẩn bị cho Student Growth hoặc một bảng riêng; bật Google Sheets API trong Google Cloud của đơn vị và cấp quyền chỉnh sửa **đúng bảng này** cho email service account. Không bật chia sẻ công khai.
2. Tạo 4 tab với hàng 1 đúng tên cột, đúng thứ tự bên dưới. Nếu bảng đã có dữ liệu, đối chiếu schema; không xóa/ghi đè để khởi tạo lại.
3. Bổ sung các biến trong `.env.student-growth.example` vào môi trường Node hiện tại. `SG_ADMIN_TOKEN` là mã riêng cho chức năng này, không phải mật khẩu Monitor. Dùng mã ngẫu nhiên ít nhất 32 ký tự; JSON service account lưu trong môi trường máy chủ, không nhập trên trang và không commit. `SG_PUBLIC_ORIGIN` phải là origin HTTPS công khai (không kèm đường dẫn).
4. `SG_EXTENSION_ORIGINS` chứa các origin `chrome-extension://<id>` thực tế, ngăn cách bằng dấu phẩy. ID có trong popup/`chrome://extensions`. Phải cấu hình đúng ID từng gói được trường dùng; không dùng ký tự đại diện.
5. Sau khi triển khai đã được phê duyệt, truy cập `/student-growth`, đăng nhập bằng mã quản trị; tạo HS, mục tiêu và kết nối từng giáo viên. Mã giáo viên chỉ hiện một lần, lưu hash SHA-256 ở Sheets. Gửi riêng cho đúng giáo viên theo quy trình của trường.
6. Nạp/cập nhật thư mục `tools/student-growth-extension` trong Chrome, tải lại tiện ích rồi tải lại trang FSP. Trong popup nhập `https://fptbnmonitor.online/student-growth` cùng mã giáo viên và cấp quyền truy cập tên miền này. Nhập riêng tên miền Monitor cũng tự nhận đường dẫn mới. Đây là bản cập nhật mã extension, không tự tải từ GitHub vào Chrome.
7. Mở tuần cần theo dõi trên FSP, bấm gửi lịch. Mở chi tiết tiết học, chọn đánh giá và lưu. Trở lại website bấm Làm mới, kiểm tra đúng học sinh, lớp, tiết, ngày và giáo viên. Phiếu demo cũ lưu trong Chrome không được tự nhập vào dữ liệu thật.

Schema (mỗi dòng dưới là hàng 1 của một tab; có thể dán phân cách bằng tab):

```text
HocSinh:
id	ma_hs	ho_ten	lop	noi_dung	muc_tieu	uu_tien	trang_thai	gv_phu_trach	ngay_xem_lai	cap_nhat_luc	phien_ban	yeu_cau_id
GiaoVien:
id	email	ho_ten	lop_duoc_phep	token_sha256	trang_thai	cap_nhat_luc	phien_ban	yeu_cau_id
TietHoc:
id	giao_vien	lop	mon	ngay	tiet	bat_dau	ket_thuc	phong	si_so	co_so	cap_nhat_luc	yeu_cau_id
DanhGia:
id	hoc_sinh_id	giao_vien	tiet_id	muc_do	nhan_xet	cap_nhat_luc	yeu_cau_id
```

`HocSinh.trang_thai`: Đang theo dõi / Đã ổn định / Tạm dừng. `HocSinh.uu_tien`: Thông thường / Cần hỗ trợ sớm. `GiaoVien.trang_thai`: Hoạt động / Đã thu hồi. Ngày tiết và ngày xem lại ở định dạng YYYY-MM-DD. Không đổi mã ID để sửa hồ sơ; dùng giao diện để giữ phiên bản và kiểm tra sửa đồng thời.

## Vận hành và giới hạn

- Dùng **một tiến trình ghi** cho Student Growth. Google Sheets không có transaction/CAS giữa nhiều máy hoặc worker; hàng đợi chỉ tuần tự hóa trong một tiến trình Node. Nếu vận hành nhiều replica, cần chuyển kho dữ liệu/khóa phân tán trước khi bật ghi đồng thời.
- Reads lấy toàn bộ vùng cột đã dùng để không cắt lịch sử sau 10.000 dòng. Dữ liệu lớn vẫn bị giới hạn bởi thời gian đáp ứng, bộ nhớ và quota Google Sheets. Không có polling tự động; bấm Làm mới khi cần. Chưa kiểm thử tải với toàn trường.
- Tên lớp đối chiếu chính xác. Chỉ gửi những lớp đã được cấp quyền; một gói lịch chứa lớp chưa cấp sẽ bị từ chối toàn bộ. Chưa suy ra quyền từ tài khoản FSP, GVCN hoặc tài khoản Monitor; quản trị cấp riêng.
- Mã quản trị lưu trong sessionStorage của tab; mã giáo viên lưu chrome.storage.local để dùng lại. Không để mã trên máy dùng chung. Khi đổi/thu hồi mã giáo viên, mã cũ không đăng nhập được. Không trả hash token trong danh sách giáo viên/báo cáo.
- Sheets ghi bằng RAW để nhận xét không trở thành công thức; không chỉnh sửa điểm danh hoặc ghi dữ liệu vào FSP.
- Không có đồng bộ nền khi FSP đóng, tự thu thập cả học kỳ, thông báo phụ huynh, nhắc việc qua email, hoặc tự cập nhật extension giữa các máy. Không gửi bất kỳ thông báo bên ngoài nào.
- Trang có CSP và no-store; API yêu cầu bearer và kiểm tra origin. API mới đi qua bộ giới hạn lưu lượng của Monitor. Đây là phân hệ xác thực riêng; trang giáo viên của Monitor vẫn dùng luồng đăng nhập cũ.

## Kiểm tra và triển khai

```sh
node --check server.js
npm test
node scripts/student-growth-preview.cjs
```

Bản xem trước ở `http://127.0.0.1:8791/student-growth`; không nạp `.env`, không dùng dữ liệu thật. Bấm **Xem minh họa**. Dừng máy chủ xem trước khi xong.

Kiểm thử gồm quy tắc so sánh, ngày/thiếu quan sát, sửa điểm không đếm trùng, phân quyền, token thu hồi, chống sửa hồ sơ cũ, ghi RAW, CSV an toàn, lọc/chi tiết trên DOM, đăng xuất khi còn yêu cầu đang chạy, địa chỉ extension, route HTTP và CORS. Kiểm tra trực tiếp trong Chrome cho giao diện desktop minh họa. Chưa xác minh luồng ghi/đọc Google Sheets thật, tải toàn trường hoặc giao diện trên thiết bị di động thật.

Workflow `Deploy FPTBN Monitor to VPS` vẫn chỉ chạy thủ công trên nhánh `feature/outline-essay-grading`; workflow kiểm thử tự động không có quyền VPS. Cần duyệt commit cụ thể trước khi triển khai/restart. Sau triển khai, xác minh health/configuration, đăng nhập, dữ liệu và luồng FSP bằng tài khoản thử nghiệm được cấp phép trước khi sử dụng ở lớp.
