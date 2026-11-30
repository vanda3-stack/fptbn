# Student Growth — database VPS và danh sách học sinh Monitor

Trang `/student-growth` chạy trong ứng dụng Express hiện tại, dùng **cùng pool MySQL** `config/database.js` và các biến `DB_*` đang có trên VPS. API giữ đường dẫn `/student-growth/api/*`. Không còn dùng Google Sheets hoặc service account. Thông tin học sinh được liên kết bằng ID với bảng `students`, lớp và năm học hiện có; phần ghi nhận/mục tiêu được lưu trong nhóm bảng riêng `sg_*`.

## Chọn học sinh có sẵn

1. Đăng nhập Student Growth bằng `SG_ADMIN_TOKEN` của người phụ trách.
2. Chọn **Thêm hồ sơ theo dõi**, tìm ít nhất 2 ký tự tên, mã học sinh hoặc lớp.
3. Chọn học sinh trong kết quả. Tìm kiếm chỉ lấy HS/lớp đang hoạt động của năm học hiện tại, phân trang 30 kết quả. Không trả mật khẩu hay dữ liệu đăng nhập của HS.
4. Mã HS, họ tên và lớp được điền từ Monitor; bổ sung nội dung cần chú ý, mục tiêu hỗ trợ, ưu tiên, người phụ trách và ngày xem lại rồi lưu.

Máy chủ tra lại ID học sinh/lớp lúc lưu; không tin tên/lớp gửi từ trình duyệt. Một học sinh chỉ có một hồ sơ Student Growth. Nếu đã theo dõi, chọn kết quả để mở hồ sơ hiện có. Không tạo thêm tài khoản HS, không đổi mật khẩu, lớp hoặc điểm danh trong hệ thống gốc.

Khi tên/mã HS hoặc tên lớp đổi trong Monitor, danh sách theo dõi đọc tên hiện hành từ nguồn. Nếu HS bị khóa hoặc chuyển lớp/năm học, hồ sơ cũ vẫn giữ lịch sử nhưng được đánh dấu cần kiểm tra, không xuất hiện trong extension cho giáo viên cũ và không được ghi nhận mới. Tìm lại chính mã HS để chọn lớp hiện tại, hoặc đổi hồ sơ sang Tạm dừng/Đã ổn định. Không được gắn hồ sơ đang có sang một HS khác.

## Dữ liệu và transaction

Lệnh khởi tạo chỉ tạo thêm các bảng dưới đây bằng `CREATE TABLE IF NOT EXISTS`, không xóa hoặc sửa cấu trúc bảng gốc:

| Bảng | Nội dung |
| --- | --- |
| `sg_students` | Hồ sơ hỗ trợ; `monitor_student_id`, `monitor_class_id` liên kết nguồn, cùng bản ghi tên/lớp tại lần lưu để đối chiếu lịch sử |
| `sg_teachers` | Phân quyền lớp và hash mã giáo viên |
| `sg_schedules` | Tiết học từ extension FSP |
| `sg_observations` | Điểm/nhận xét hiện hành theo học sinh, giáo viên, tiết |
| `sg_revisions` | Các phiên bản đã lưu và mã yêu cầu để chống ghi trùng khi gửi lại |
| `sg_write_lock` | Hàng khóa chung giữa các tiến trình ghi |
| `sg_schema_versions` | Đánh dấu khởi tạo thành công |

Mỗi lần ghi sử dụng một transaction InnoDB: lấy khóa hàng chung, kiểm tra lại quyền và phiên bản, lưu hồ sơ/ghi nhận cùng lịch sử, rồi commit. Lỗi giữa chừng rollback cả phần hiện hành và lịch sử. Khóa thuộc database nên dùng được giữa nhiều tiến trình Node. Mã học sinh nguồn có ràng buộc duy nhất trong nhóm hồ sơ, và mã giáo viên lưu SHA-256. Không tự tạo schema trong request; API báo chưa sẵn sàng trước khi chạy khởi tạo.

Tìm kiếm và ghi dùng tham số SQL. Nhận xét bắt đầu bằng dấu `=` vẫn là văn bản. Trang có CSP/no-store; API yêu cầu bearer và kiểm tra origin. Nhóm API mới đi qua bộ giới hạn lưu lượng của Monitor. Trang giáo viên/HS cũ tiếp tục dùng luồng đăng nhập hiện tại. Quyền Student Growth vẫn được cấp riêng theo lớp; chưa tự suy ra từ GVCN/FSP.

## Khởi tạo trên VPS

Thực hiện bằng hosting owner, trong thư mục ứng dụng đã cập nhật mã nguồn. Cấu hình `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` được tái sử dụng từ `.env` hiện tại; không chép mật khẩu vào lệnh hoặc GitHub.

```sh
node scripts/student-growth-db.mjs --init --configure
```

Lệnh kiểm tra cấu trúc danh sách HS hiện tại bằng truy vấn không lấy bản ghi, tạo các bảng `sg_*`, và tạo `SG_ADMIN_TOKEN` ngẫu nhiên nếu chưa có. Mã được ghi vào `.env`, không in ra console. File `.env` được đặt quyền 600 khi tạo mã. Nếu mã đã có thì giữ nguyên; mã rỗng hoặc dưới 32 ký tự yêu cầu quản trị sửa lại. Có thể chạy khởi tạo lại khi cần; không xóa dữ liệu đã có.

Mở `.env` bằng trình soạn thảo trên VPS/vPanel để lấy `SG_ADMIN_TOKEN` dùng đăng nhập. Không gửi file hoặc mã này vào chat. Nếu SG_ADMIN_TOKEN được cấp qua môi trường của vPanel, dùng giá trị ở đó.

Cấu hình thêm khi kết nối extension:

- `SG_PUBLIC_ORIGIN`: mặc định `https://fptbnmonitor.online`, không gồm `/student-growth`.
- `SG_EXTENSION_ORIGINS`: các origin `chrome-extension://<id>` thực tế, ngăn cách bằng dấu phẩy; không dùng ký tự đại diện. ID có ở cuối popup hoặc `chrome://extensions`.

Khởi động lại service theo quy trình vPanel sau khi đổi môi trường. Kiểm tra:

```sh
node scripts/student-growth-db.mjs --check
curl -fsS https://fptbnmonitor.online/student-growth/api/health
```

Kết quả mong đợi: `storage: MySQL`, `databaseReady: true`, `configured: true`. Health không thay thế kiểm tra đăng nhập, tìm học sinh, tạo hồ sơ và ghi nhận thử bằng tài khoản được cấp phép.

## Extension

Bản 2.2 tại `tools/student-growth-extension/` giữ định dạng API/điểm của bản trước, cập nhật thông báo lưu vào database VPS. Cập nhật thư mục đã nạp trong Chrome, Reload extension rồi tải lại FSP. Trong popup nhập `https://fptbnmonitor.online/student-growth` và mã giáo viên do quản trị cấp. Quản trị tạo/chỉnh quyền tại tab Giáo viên & phân quyền; mã chỉ hiện một lần.

Giáo viên mở tuần FSP, gửi lịch, mở chi tiết tiết học và lưu ghi nhận. Dữ liệu được ghi vào database VPS. Chỉ gửi lịch những lớp được cấp quyền; một gói có lớp ngoài quyền bị từ chối toàn bộ. Website bấm Làm mới để xem. Phiếu demo cũ vẫn lưu riêng trong Chrome, không tự nhập vào dữ liệu thật. Không có cập nhật Chrome tự động qua GitHub, không tự tải cả học kỳ hoặc sửa điểm danh FSP.

## Báo cáo tiến bộ

Giữ đầy đủ tổng quan, hồ sơ chi tiết, lịch sử theo ngày/tiết/môn/GV, báo cáo lớp, bộ lọc 7/14/30 ngày hoặc tùy chọn tối đa 366 ngày và xuất CSV. Minh họa dùng dữ liệu giả lập trong bộ nhớ; không đọc hoặc ghi HS thật. CSV theo bộ lọc, có BOM tiếng Việt và vô hiệu hóa nội dung có thể trở thành công thức.

Ngày báo cáo lấy từ ngày tiết học, không lấy ngày sửa nhận xét. Mỗi cặp HS–GV–tiết có một điểm hiện hành; sửa vẫn giữ lịch sử trong `sg_revisions`. Thang điểm: -1 Cần hỗ trợ thêm; 0 Chưa thay đổi; 1 Tiến bộ nhẹ; 2 Tiến bộ rõ; 9 Chưa quan sát. Mức 9 được thống kê riêng, không tính vào điểm TB/tỷ lệ tích cực.

So với kỳ liền trước có cùng số ngày, mỗi kỳ cần ít nhất 2 ghi nhận hợp lệ trên 2 ngày khác nhau. Điểm TB tăng từ 0,5: Có tiến bộ; giảm từ 0,5: Cần hỗ trợ thêm; còn lại: Chưa thay đổi rõ. Thiếu minh chứng: Chưa đủ dữ liệu. “Đã ổn định” do người phụ trách chọn, không tự gán bằng điểm số.

Tỷ lệ ghi nhận tiến bộ là số mức 1/2 trên số mức -1/0/1/2, khác tỷ lệ HS có xu hướng tiến bộ. Bao phủ tính trên các tiết đã đồng bộ của lớp hiện tại, bao gồm mức 9; không suy ra vắng học hoặc toàn bộ thời khóa biểu. Hiển thị giờ Việt Nam. Khi so sánh khác môn/giáo viên, người phụ trách cần xem cùng mục tiêu và minh chứng.

## Kiểm thử và giới hạn

```sh
node --check server.js
npm test
node scripts/student-growth-preview.cjs
```

Preview localhost: `http://127.0.0.1:8791/student-growth`; dùng **Xem minh họa**, không nạp `.env` hoặc kết nối database thật. Bộ test cục bộ dùng fixture/DOM/HTTP; test MySQL thật chạy trong workflow `Student Growth MySQL checks (no deployment)` với database thử nghiệm riêng. Test thật xác minh liên kết danh sách sẵn có, phân trang, không lộ mật khẩu, lưu qua lần tạo API mới, transaction rollback, phiên bản, gửi lại và ghi đồng thời giữa hai API.

Chưa kiểm thử tải toàn trường, database production, thiết bị di động thật hoặc luồng FSP ghi vào VPS thật. Báo cáo đang đọc toàn bộ bản ghi hiện hành; lịch sử phiên bản tách riêng nên không làm tăng số dòng cần đọc cho mỗi lần làm mới. Cần đánh giá phân trang/cache nếu quy mô lớn. Không tự di chuyển dữ liệu từ Google Sheets từng được cấu hình trước đó; nếu có dữ liệu cũ cần kế hoạch chuyển riêng. Dữ liệu demo không được di chuyển.

## Cập nhật VPS do người quản trị thực hiện

Sau khi kiểm tra commit đã bàn giao, cập nhật nhánh `feature/outline-essay-grading` bằng fast-forward dưới hosting owner, chạy `npm ci`, syntax/tests, khởi tạo `--init --configure`, rồi restart service `vpanel-node@1-2.service`. Sao lưu database theo quy trình VPS trước khi thay đổi. Không chạy Git bằng root trong cây mã của owner, không reset-hard, không xóa bảng hoặc thay thế `.env`.

Workflow `Deploy FPTBN Monitor to VPS` vẫn chỉ kích hoạt thủ công. Nếu dùng workflow để lấy code, vẫn cần chạy bước khởi tạo database và nạp cấu hình lần đầu trên VPS, sau đó restart service. Push GitHub chỉ chạy kiểm thử, không tự triển khai. Lệnh khởi tạo/triển khai trong tài liệu chỉ dành cho người quản trị tự chạy; tác vụ này không thực thi trên VPS.
