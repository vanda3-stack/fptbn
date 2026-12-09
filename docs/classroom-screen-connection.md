# Kết nối màn hình lớp học — 09/12/2026

Phạm vi: ổn định việc nhận hình HS → GV và GV → HS; giữ nguyên FPS,
độ phân giải, cấu hình capture và chất lượng focus/grid.

## Các lỗi ứng dụng đã sửa

- `student-list` và `student-screen-ready` trùng nhau không còn đóng peer đang
  kết nối/đã kết nối. Tương tự với luồng GV phát cho HS.
- `ontrack` và `connected` chưa đủ để báo đang xem. Chỉ khung hình được giải mã
  (`framesDecoded` hoặc video frame callback) mới kết thúc thời hạn chờ hình.
- Chờ hình đầu tiên tối đa 15 giây, rồi thử lại. Mất kết nối tạm thời có khoảng
  chờ 8 giây để tự hồi phục, tránh đóng kết nối ngay khi Wi-Fi chập chờn.
- Không dừng vĩnh viễn sau ba lần lỗi: tiếp tục thử chậm với thời gian giãn cách
  20–25 giây khi HS vẫn chia sẻ. Dừng thử khi HS ngừng chia sẻ/rời lớp hoặc GV
  dừng phát/kết thúc lớp. Màn hình tĩnh không bị coi là mất kết nối.
- GV → HS tự thử lại khi video lỗi dù Socket.IO còn hoạt động. HS có thể yêu
  cầu phục hồi nếu đã kết nối nhưng chưa nhận được hình. Server kiểm tra vai trò
  và cùng phòng lớp; sự kiện này chịu giới hạn tần suất hiện có.
- Mỗi lần kết nối có `negotiationId` riêng để bỏ answer/ICE cũ đến muộn.
  ICE đến trước offer được giữ lại. Client cũ không có id vẫn được hỗ trợ,
  nhưng phải tải lại cả trang GV và HS để dùng đầy đủ bản sửa.
- Các thao tác SDP bất đồng bộ giữ peer riêng, kiểm tra peer còn hiện hành sau
  mỗi lần chờ. Phòng EXAM tiếp tục có kết nối riêng cho từng GV giám sát.
- Bật `tryAllTransports` để Socket.IO có thể thử polling khi WebSocket thất bại.

## Kiểm tra đường mạng hiện hành (chỉ đọc)

Kiểm tra từ máy phát triển ngày 09/12/2026, khoảng 11:16–11:26 giờ Việt Nam:

- HTTPS `/api/status`: HTTP 200.
- WebSocket Engine.IO: bắt tay được, khoảng 43 ms trong phép đo này.
- TURN tại địa chỉ cấu hình, UDP/TCP 3478: không phản hồi trong phép thử
  Allocate 3,5 giây; kiểm tra chéo TCP 8 giây và bốn gói STUN/8 giây cũng hết hạn.
- STUN đối chứng Google UDP: có phản hồi (105 ms); TCP 443 của VPS kết nối được.

Đây là dấu hiệu đường TURN không truy cập được từ điểm kiểm tra. Chưa xác định
là dịch vụ coturn, firewall VPS/nhà cung cấp hay tuyến mạng. Chưa nhận challenge
nên chưa kiểm chứng xác thực TURN; chưa chuyển video thật qua relay.
HTTPS/WebSocket hoạt động không chứng minh TURN hoạt động.

Nếu GV–HS không kết nối trực tiếp được thì cần khôi phục TURN. Sửa logic client
không tự sửa được dịch vụ/firewall mạng. Chưa có phép đo trên mạng lớp thực tế.

## Kiểm thử và giới hạn

- Kiểm tra cú pháp server, hai client và helper: đạt. `npm test`: 359 test,
  358 đạt, 0 lỗi, 1 test MySQL bỏ qua (không có cấu hình DB kiểm thử).
- Hồi quy bao gồm thông báo trùng, không có khung hình, đứt mạng tạm thời,
  thử lại quá ba lần, SDP/ICE đến muộn, offer chồng nhau, EXAM nhiều GV,
  yêu cầu phục hồi đúng quyền và dọn timer khi dừng chia sẻ.
- Chrome headless cục bộ: hai HS giả lập, hình được giải mã cả hai chiều;
  thông báo sẵn sàng trùng giữ nguyên peer; nhận lại hình sau phục hồi từng chiều.
  Canvas giả lập và host ICE cục bộ; không dùng tài khoản hay màn hình HS thật.
- Kiểm thử cục bộ không chứng minh khả năng kết nối giữa hai mạng khác nhau,
  độ ổn định Wi-Fi lớp đông, hoặc việc TURN production đã hoạt động.

## Chẩn đoán trên VPS và nghiệm thu

Quản trị viên có thể chạy script chỉ đọc sau khi có mã nguồn tại VPS:

```bash
bash scripts/diagnose-screen-network.sh
```

Script không cài đặt, không đọc `.env`/tài khoản TURN, không sửa firewall,
không truy cập DB hay restart. Một số số liệu có thể cần quyền đọc của quản trị.
Đối chiếu trạng thái coturn/turnserver, listener 3478 UDP/TCP, `external-ip`,
và dải `min-port`/`max-port` với firewall VPS và firewall nhà cung cấp.
Không mở dải cổng tùy đoán khi chưa đọc cấu hình thực tế.

Sau khi quản trị khôi phục đường TURN, kiểm thử ép `iceTransportPolicy: 'relay'`
trong một phiên thử riêng và xác nhận có hình hai chiều; thấy relay candidate
chưa đủ chứng minh video chuyển được. Không đổi cấu hình relay-only toàn hệ thống.

Khi cập nhật ứng dụng, dùng workflow Deploy FPTBN Monitor to VPS, đúng nhánh
`feature/outline-essay-grading`, kiểm tra commit đã duyệt; sau đó tải lại trang
GV và HS. Nghiệm thu một cặp GV/HS cùng LAN, một cặp khác mạng, rồi một lớp
đầy đủ: mất Wi-Fi ngắn, trở lại mạng, ngừng/bật lại chia sẻ, GV kết nối lại,
và phòng EXAM nhiều GV. Chưa thực hiện triển khai hoặc restart trong lần sửa này.

Tham khảo API: https://www.w3.org/TR/webrtc/#set-description và
https://socket.io/docs/v4/client-options/#tryalltransports.
