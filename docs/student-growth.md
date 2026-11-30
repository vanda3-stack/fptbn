# Student Growth 3.1

Trang `/student-growth` dùng cùng database MySQL và phong cách giao diện navy của FPTBN Monitor. Giáo viên đăng nhập bằng email `@fe.edu.vn` và mật khẩu tài khoản giáo viên Monitor hiện có. Đây là đăng nhập tài khoản Monitor, không phải SSO Outlook/Google; không cần SG_ADMIN_TOKEN hoặc mã kết nối giáo viên của bản 2.x.

## Quyền và luồng sử dụng

Admin đăng nhập `/admin` bằng tài khoản quản trị hiện tại, mở **Giáo viên**, tìm đúng tài khoản FE và bấm **Sửa tài khoản và phân quyền** (nút bút chì). Phân quyền không còn là một trang riêng.

Danh sách giáo viên bổ sung các cột GVCN/lớp chủ nhiệm, lớp giảng dạy và Student Growth. Bộ lọc cho phép xem GVCN, không là GVCN, tài khoản được vào web và khối trưởng THCS. Tên/mail và mã lớp đều dùng dữ liệu hiện có.

Trong cửa sổ Sửa giáo viên:

- **Là giáo viên chủ nhiệm:** chọn các lớp chủ nhiệm của năm học hiện tại.
- **Cho phép đăng nhập website Student Growth:** chỉ bật cho GVCN hoặc khối trưởng THCS. Là GVCN nhưng chưa được bật quyền này thì chưa đăng nhập web được.
- **Khối trưởng THCS:** xem tổng hợp và xuất báo cáo tất cả khối 6–9, kể cả không kiêm GVCN. Không tự có quyền sửa hồ sơ của các lớp ngoài chủ nhiệm.
- **Lớp giảng dạy:** chọn các lớp GVBM đánh giá qua extension; có lọc THCS (6–9), THPT (10–12), tìm mã lớp và chọn hàng loạt theo cấp. Phân lớp giảng dạy không tự cấp quyền đăng nhập website.

Một tài khoản có thể kiêm nhiều vai trò. Tài khoản mới được tạo bằng luồng Thêm giáo viên hiện tại; sau khi lưu, mở Sửa để phân công. Khóa tài khoản Monitor làm các quyền đăng nhập không còn hiệu lực.

**Lưu giáo viên** cập nhật tên/email và quyền trong một transaction, qua đường POST cập nhật giáo viên hiện có. Phần lịch sử tác giả ghi nhận được đồng bộ theo email khi đổi tài khoản. Giao diện đọc lại tài khoản/phân quyền từ máy chủ và so phiên bản/nội dung trước khi báo thành công; nếu phản hồi ghi không rõ, bắt buộc tải lại tài khoản/quyền trước khi gửi tiếp. Lỗi SQL hiển thị mã chẩn đoán an toàn, không trả truy vấn, mật khẩu hoặc dữ liệu nhạy cảm.

Luồng sử dụng:

1. Admin cấp lớp chủ nhiệm và bật quyền web cho GVCN; cấp lớp dạy cho GVBM. Cấp riêng khối trưởng THCS và bật quyền web cho người xem tổng hợp.
2. GVCN vào `/student-growth`, đăng nhập email FE và mật khẩu Monitor, tìm HS có sẵn trong lớp mình rồi bổ sung nội dung/mục tiêu hỗ trợ.
3. GVBM đăng nhập FE trong extension, mở FSP và lưu nhận xét từng tiết. Tài khoản chỉ có lớp dạy dùng được extension nhưng bị chặn khi đăng nhập web hoặc gọi API báo cáo/danh sách web.
4. HS GVCN vừa thêm xuất hiện trong phiếu đang mở khoảng 20 giây hoặc khi mở lại tiết. Nhận xét chưa lưu được giữ cho HS còn theo dõi.
5. GVCN xem tiến bộ lớp mình; khối trưởng xem tổng hợp toàn THCS, tải CSV để tổng hợp báo cáo lãnh đạo. Chưa có chức năng tự gửi email báo cáo.

Quyền GVBM được Admin phân cho lớp thực sự giảng dạy; không tự tin cậy dữ liệu FSP do trình duyệt gửi làm bằng chứng quyền. Lớp/năm học hết hiệu lực không tạo quyền. Cần rà soát phân công khi đổi năm học.

## Liên kết dữ liệu HS hiện có

Hồ sơ hỗ trợ liên kết bằng `monitor_student_id` và `monitor_class_id` với `students`, `student_enrollments`, `classes`, `school_years` của Monitor. Không tạo lại tài khoản HS hoặc đổi mật khẩu/lớp nguồn. Máy chủ tra lại thông tin gốc khi lưu, kiểm tra quyền theo ID lớp và ngăn hồ sơ theo dõi trùng cùng HS.

Tên/mã HS và tên lớp hiện hành được đọc từ nguồn. Khi HS chuyển lớp, bị khóa hoặc hết năm học, hồ sơ cũ giữ lịch sử nhưng cần kiểm tra lại; extension không được đánh giá tiếp trong lớp cũ. Người phụ trách có thể cập nhật đúng lớp được cấp hoặc chuyển hồ sơ sang Tạm dừng/Đã ổn định. Không được gắn hồ sơ đang có sang một HS khác.

Dữ liệu trả về website được lọc ở máy chủ. GVCN/khối trưởng chỉ tải hồ sơ và nhận xét trong phạm vi xem; GVBM chỉ tải hồ sơ đang theo dõi trong lớp dạy cùng ghi nhận của chính mình. API tìm kiếm, báo cáo, sửa hồ sơ và đánh giá đều thực thi phân quyền. Không trả password/hash token cho trình duyệt.

## Phiên và đăng nhập

Tài khoản giáo viên phải đang hoạt động, có mật khẩu trong Monitor và được Admin bật quyền web kèm lớp chủ nhiệm hoặc quyền khối trưởng THCS. GVBM chỉ cần lớp giảng dạy để đăng nhập extension. Chưa được cấp quyền thì không đọc danh sách HS. Email khác `@fe.edu.vn` không được đăng nhập Student Growth.

Phiên web tối đa 8 giờ, extension tối đa 7 ngày. Database chỉ lưu hash phiên. Extension lưu mã phiên, không lưu mật khẩu. Phiên tồn tại qua restart Node; đổi mật khẩu/khóa tài khoản Monitor làm phiên cũ không còn hợp lệ. Mỗi yêu cầu đọc/ghi lấy quyền hiện hành; transaction kiểm tra lại sau khi lấy khóa ghi. Đăng xuất thu hồi phiên FE hiện tại.

Admin mở Student Growth bằng phiên admin Monitor hiện tại. API phân quyền luôn qua middleware admin, xác minh admin còn hoạt động, dùng kiểm tra phiên bản để ngăn lưu đè phân công mới hơn và lưu lịch sử thay đổi quyền.

CORS chấp nhận cùng origin, FSP và Chrome extension origin đúng định dạng; mỗi yêu cầu vẫn cần bearer FE hợp lệ và quyền lớp. Không dùng cookie để đăng nhập ngầm. Vì ID unpacked extension có thể khác giữa các máy, không cần nhập từng ID vào `.env`. Các cấu hình origin bổ sung cũ vẫn được giữ tương thích. Trang có CSP/no-store và API đi qua giới hạn lưu lượng Monitor.

## Database và cập nhật

Dùng pool `config/database.js` và các biến DB_* hiện có, không dùng Google Sheets. Lệnh sau kiểm tra cấu trúc nguồn bằng truy vấn không lấy bản ghi và tạo/cập nhật các bảng `sg_*`:

```sh
node scripts/student-growth-db.mjs --init
```

Khởi tạo là additive/rerunnable, không xóa dữ liệu 2.2, không thay mật khẩu hay `.env`:

| Bảng | Nội dung |
| --- | --- |
| sg_students | Hồ sơ hỗ trợ, liên kết nguồn và bản ghi tên/lớp tại lần lưu |
| sg_teachers | Danh tính tác giả ghi nhận, nối với giáo viên FE theo email |
| sg_schedules | Tiết học từ extension |
| sg_observations | Ghi nhận hiện hành theo HS–GV–tiết |
| sg_revisions | Các phiên bản hồ sơ/đánh giá và mã yêu cầu chống ghi trùng |
| sg_write_lock | Khóa chung giữa các tiến trình ghi |
| sg_schema_versions | Phiên bản schema; bản 3.1 yêu cầu version 3 |
| sg_access | Phân lớp chủ nhiệm, lớp giảng dạy, khối THCS, cờ web_enabled và phiên bản |
| sg_sessions | Hash phiên FE, hạn dùng và dấu kiểm tra đổi mật khẩu |
| sg_access_audit | Lịch sử thay đổi phân quyền của Admin |

Ghi hồ sơ, ghi nhận, phân quyền và đăng nhập dùng transaction InnoDB cùng khóa hàng; lỗi rollback phần hiện hành và lịch sử, kể cả khi lưu đồng thời tài khoản giáo viên và quyền. SQL dùng tham số; dữ liệu nhận xét là văn bản. Quyền được kiểm tra lại bên trong transaction. Lưu theo phiên bản chống ghi đè hồ sơ đang được người khác chỉnh sửa; mã yêu cầu giữ tính idempotent khi gửi lại.

Để cập nhật từ bản trước: lấy đúng commit nhánh `feature/outline-essay-grading`, `npm ci`, syntax/tests, chạy khởi tạo, rồi restart service `vpanel-node@1-2.service`. `--configure` cũ còn được chấp nhận nhưng không sinh SG_ADMIN_TOKEN. Khóa cũ trong `.env` không cần xóa; bản 3.1 không dùng nó để đăng nhập. Chạy:

```sh
node scripts/student-growth-db.mjs --check
curl -fsS https://fptbnmonitor.online/student-growth/api/health
```

Health mong đợi: storage MySQL, version 3.1.0, databaseReady/configured true, auth FE Monitor. Sau cập nhật, Admin phải phân quyền trước khi giáo viên đăng nhập. Migration thêm cột web_enabled theo cách có thể chạy lại. GVCN/khối trưởng THCS đã được cấp quyền trước được giữ quyền web; các quyền đã tắt ở cột mới không bị bật lại khi chạy khởi tạo. GVBM đơn thuần không được kế thừa quyền web. Các mã 2.x không tự trở thành quyền FE mới; dữ liệu cũ vẫn giữ và tác giả FE nối theo email khi đăng nhập. Không tự nhập dữ liệu demo hoặc Google Sheets cũ.

## Extension

Cập nhật thư mục `tools/student-growth-extension/` lên 3.0, Reload tiện ích trong `chrome://extensions`, rồi tải lại FSP. Popup nhập `https://fptbnmonitor.online/student-growth`, email FE và mật khẩu Monitor; Chrome yêu cầu quyền truy cập tên miền này. Chỉ cần cập nhật gói một lần để có tính năng mới, không cần tải lại tiện ích mỗi khi GVCN thêm HS. Chưa có cơ chế cập nhật mã Chrome tự động từ GitHub.

## Báo cáo

Giữ tổng quan, báo cáo lớp, hồ sơ chi tiết, lịch sử ngày/tiết/môn/GV, lọc trạng thái/xu hướng/ngày và xuất CSV có BOM tiếng Việt. CSV theo phạm vi/bộ lọc hiện tại, vô hiệu hóa nội dung có thể trở thành công thức. Minh họa dùng dữ liệu giả lập trong bộ nhớ.

Ngày báo cáo lấy từ tiết học, không lấy ngày sửa nhận xét. Thang điểm: -1 Cần hỗ trợ thêm; 0 Chưa thay đổi; 1 Tiến bộ nhẹ; 2 Tiến bộ rõ; 9 Chưa quan sát. Mức 9 thống kê riêng, loại khỏi điểm TB/tỷ lệ tích cực. Mỗi HS–GV–tiết có một điểm hiện hành; sửa giữ bản cũ trong lịch sử.

Hai kỳ liền nhau có cùng số ngày, mỗi kỳ cần ít nhất 2 ghi nhận hợp lệ trên 2 ngày khác nhau. Điểm TB tăng từ 0,5: Có tiến bộ; giảm từ 0,5: Cần hỗ trợ thêm; còn lại: Chưa thay đổi rõ. Thiếu minh chứng: Chưa đủ dữ liệu. “Đã ổn định” do người phụ trách chọn. Tỷ lệ ghi nhận tiến bộ là số mức 1/2 trên số mức -1/0/1/2, khác tỷ lệ HS có xu hướng tiến bộ. Bao phủ chỉ tính tiết đã đồng bộ của lớp, không suy ra vắng học. Khi khác môn/GV, cần xem cùng mục tiêu và minh chứng. Giờ hiển thị theo Việt Nam.

## Kiểm thử và giới hạn

```sh
node --check server.js
npm test
node scripts/student-growth-preview.cjs
```

Preview localhost `/student-growth` không nạp `.env` hoặc dùng database thật. Workflow MySQL riêng dùng database thử nghiệm với các kiểm tra: lưu/rollback/ghi đồng thời, tìm HS nguồn, FE login, GVCN/khối trưởng/GVBM, cập nhật danh sách sang extension, thu hồi quyền, đổi mật khẩu và đăng xuất. DOM tests kiểm tra giao diện FE, phân quyền Admin và tự cập nhật phiếu giữ bản nháp. Chrome desktop được kiểm tra trực tiếp cho giao diện navy theo Monitor.

Chưa xác minh luồng FE/FSP bằng tài khoản thật sau triển khai, thiết bị di động thật hoặc tải toàn trường. Dữ liệu hiện hành được đọc đầy đủ; cần đánh giá phân trang/cache khi quy mô lớn. Không có email/thông báo ngoài ứng dụng hoặc phân tích tự động thay quyết định của giáo viên.

Tác vụ phát triển chỉ cập nhật GitHub; không tự chạy lệnh VPS, migration production hoặc restart. Workflow triển khai vẫn thủ công. Lệnh cập nhật VPS được bàn giao để người quản trị tự chạy.
