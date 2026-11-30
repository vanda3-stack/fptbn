# Student Growth 3.0

Trang `/student-growth` dùng cùng database MySQL và phong cách giao diện navy của FPTBN Monitor. Giáo viên đăng nhập bằng email `@fe.edu.vn` và mật khẩu tài khoản giáo viên Monitor hiện có. Đây là đăng nhập tài khoản Monitor, không phải SSO Outlook/Google; không cần SG_ADMIN_TOKEN hoặc mã kết nối giáo viên của bản 2.x.

## Quyền và luồng sử dụng

Admin đăng nhập `/admin` bằng tài khoản quản trị hiện tại, mở mục **Student Growth**, chọn giáo viên FE và lưu ba nhóm quyền độc lập:

| Quyền | Phạm vi |
| --- | --- |
| GVCN | Thêm/sửa hồ sơ cần chú ý của HS thuộc các lớp chủ nhiệm được cấp; xem nhận xét tất cả môn và báo cáo của những lớp này |
| GVBM | Extension hiển thị HS đang theo dõi trong các lớp giảng dạy được cấp; lưu đánh giá vào tiết của chính giáo viên |
| Khối trưởng | Chỉ xem danh sách, nhận xét và tiến bộ trong các khối được cấp; nút chọn khối 6–12 cấp toàn bộ THCS & THPT hiện tại |

Một giáo viên có thể kiêm nhiều quyền. Khối trưởng không sửa hồ sơ trừ khi cũng là GVCN của lớp đó. Bỏ chọn toàn bộ ba nhóm rồi lưu để thu hồi quyền Student Growth. Các tài khoản/lớp bị khóa hoặc năm học hết hiệu lực không tạo quyền mới. Cần rà soát phân công khi đổi năm học. Chưa có giao diện phân quyền xem các năm học đã kết thúc.

1. GVCN mở `/student-growth`, đăng nhập FE, chọn **Thêm hồ sơ theo dõi**.
2. Tìm tên, mã HS hoặc lớp, chọn HS từ danh sách Monitor. Tìm kiếm chỉ trả HS lớp chủ nhiệm hiện tại, 30 kết quả/trang. Tên/mã/lớp được điền từ nguồn; bổ sung nội dung cần chú ý, mục tiêu, ưu tiên và ngày xem lại.
3. GVBM đăng nhập FE trong popup extension 3.0, mở FSP và gửi lịch. Mở tiết để đánh giá HS cần chú ý và ghi minh chứng.
4. Phiếu đang mở tự kiểm tra danh sách khoảng 20 giây và khi trở lại tab: HS GVCN vừa thêm xuất hiện, HS tạm dừng/ổn định bị gỡ; nhận xét chưa lưu của các HS còn theo dõi được giữ. Mở lại tiết luôn lấy dữ liệu mới. Trình duyệt có thể trì hoãn đồng hồ ở tab nền; lỗi kết nối có thông báo riêng, không được coi là đã đồng bộ.
5. GVCN/khối trưởng bấm **Làm mới** trên website để xem minh chứng, báo cáo lớp, điểm so sánh và xuất CSV theo phạm vi được cấp.

Quyền GVBM được Admin phân riêng cho các lớp họ thực sự dạy. Không tự coi lớp do trình duyệt FSP gửi lên là bằng chứng phân quyền. Khi gửi lịch, extension bỏ qua các tiết ngoài lớp được cấp; máy chủ vẫn kiểm tra lại từng tiết/HS. Chỉ đồng bộ tuần FSP đang mở, không tự đọc cả học kỳ hoặc sửa điểm danh.

## Liên kết dữ liệu HS hiện có

Hồ sơ hỗ trợ liên kết bằng `monitor_student_id` và `monitor_class_id` với `students`, `student_enrollments`, `classes`, `school_years` của Monitor. Không tạo lại tài khoản HS hoặc đổi mật khẩu/lớp nguồn. Máy chủ tra lại thông tin gốc khi lưu, kiểm tra quyền theo ID lớp và ngăn hồ sơ theo dõi trùng cùng HS.

Tên/mã HS và tên lớp hiện hành được đọc từ nguồn. Khi HS chuyển lớp, bị khóa hoặc hết năm học, hồ sơ cũ giữ lịch sử nhưng cần kiểm tra lại; extension không được đánh giá tiếp trong lớp cũ. Người phụ trách có thể cập nhật đúng lớp được cấp hoặc chuyển hồ sơ sang Tạm dừng/Đã ổn định. Không được gắn hồ sơ đang có sang một HS khác.

Dữ liệu trả về website được lọc ở máy chủ. GVCN/khối trưởng chỉ tải hồ sơ và nhận xét trong phạm vi xem; GVBM chỉ tải hồ sơ đang theo dõi trong lớp dạy cùng ghi nhận của chính mình. API tìm kiếm, báo cáo, sửa hồ sơ và đánh giá đều thực thi phân quyền. Không trả password/hash token cho trình duyệt.

## Phiên và đăng nhập

Tài khoản giáo viên phải đang hoạt động, có mật khẩu trong Monitor và được Admin cấp ít nhất một quyền Student Growth. Chưa được cấp quyền thì không đọc danh sách HS. Email khác `@fe.edu.vn` không được đăng nhập Student Growth.

Phiên web tối đa 8 giờ, extension tối đa 7 ngày. Database chỉ lưu hash phiên. Extension lưu mã phiên, không lưu mật khẩu. Phiên tồn tại qua restart Node; đổi mật khẩu/khóa tài khoản Monitor làm phiên cũ không còn hợp lệ. Mỗi yêu cầu đọc/ghi lấy quyền hiện hành; transaction kiểm tra lại sau khi lấy khóa ghi. Đăng xuất thu hồi phiên FE hiện tại.

Admin mở Student Growth từ liên kết trong trang phân quyền bằng phiên admin Monitor hiện tại. API phân quyền luôn qua middleware admin, xác minh admin còn hoạt động, dùng kiểm tra phiên bản để ngăn lưu đè phân công mới hơn và lưu lịch sử thay đổi quyền.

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
| sg_schema_versions | Phiên bản schema; bản 3.0 yêu cầu version 2 |
| sg_access | Phân lớp chủ nhiệm, lớp giảng dạy, phạm vi khối và phiên bản |
| sg_sessions | Hash phiên FE, hạn dùng và dấu kiểm tra đổi mật khẩu |
| sg_access_audit | Lịch sử thay đổi phân quyền của Admin |

Ghi hồ sơ, ghi nhận, phân quyền và đăng nhập dùng transaction InnoDB cùng khóa hàng; lỗi rollback phần hiện hành và lịch sử. SQL dùng tham số; dữ liệu nhận xét là văn bản. Quyền được kiểm tra lại bên trong transaction. Lưu theo phiên bản chống ghi đè hồ sơ đang được người khác chỉnh sửa; mã yêu cầu giữ tính idempotent khi gửi lại.

Để cập nhật từ 2.2: lấy đúng commit nhánh `feature/outline-essay-grading`, `npm ci`, syntax/tests, chạy khởi tạo, rồi restart service `vpanel-node@1-2.service`. `--configure` cũ còn được chấp nhận nhưng không sinh SG_ADMIN_TOKEN. Khóa cũ trong `.env` không cần xóa; bản 3.0 không dùng nó để đăng nhập. Chạy:

```sh
node scripts/student-growth-db.mjs --check
curl -fsS https://fptbnmonitor.online/student-growth/api/health
```

Health mong đợi: storage MySQL, version 3.0.0, databaseReady/configured true, auth FE Monitor. Sau cập nhật, Admin phải phân quyền trước khi giáo viên đăng nhập. Các phân công/mã 2.x không tự trở thành quyền FE mới; dữ liệu cũ vẫn giữ và tác giả FE nối theo email khi đăng nhập. Không tự nhập dữ liệu demo hoặc Google Sheets cũ.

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
