# Vấn đề và cách giải quyết

`☐` Chưa xác nhận hoàn tất · `☑` Đã triển khai và kiểm tra.

Đây là các quyết định đã thống nhất. Sau hoàn tác/dọn dẹp, cần kiểm tra lại trước khi tick; không coi thử nghiệm trước đó là trạng thái hiện tại. Chỉ người dùng thao tác Git/GitHub.

| # | Vấn đề | Cách giải quyết | Triển khai |
|---|---|---|:---:|
| 1 | Dòng đầu `new/dlu_user.csv` lỗi CSV | Bỏ đúng bản ghi đầu khi nhập; giữ nguyên CSV gốc. Xác minh mapping; cột chưa rõ nghĩa không tự gán. | ☐ |
| 2 | `idnumber` gần như trống | MSSV lấy chuỗi 7 số trong username; không có thì tìm phần email trước `@`; ưu tiên username. `tx2000000` → `2000000`. | ☑ |
| 3 | Nhận diện sinh viên | Dùng quy ước mã 7 số đã chọn; không có mã thì không đăng nhập dashboard. Trường hợp nhiều mã/dãy dài phải xử lý rõ, không gán tùy tiện. Khóa nối vẫn là `user.id`. | ☑ |
| 4 | User bị xóa/đình chỉ | Chặn đăng nhập nếu `deleted=1` hoặc `suspended=1`; không tự xóa lịch sử học tập. | ☑ |
| 5 | Thiếu mật khẩu thật | Demo: mật khẩu bằng username, Moodle DB lưu bcrypt → ETL → DWH → backend. Không dùng công khai/production; không xin mật khẩu thật. | ☑ |
| 6 | Cohort không phản ánh lớp | Bỏ phụ thuộc cohort trong ETL và bỏ lớp trên dashboard; không suy đoán lớp. | ☑ |
| 7 | Quiz và ôn tập câu sai | Bỏ toàn bộ chức năng, KPI và phụ thuộc quiz/question khỏi ETL/backend/dashboard. | ☑ |
| 8 | Chức năng thay quiz | Để “Điểm thành phần” xét sau cùng, kiểm tra dữ liệu trước; nếu làm thì loại đầu điểm quiz. | ☐ |
| 9 | Môn chưa có điểm bị bỏ sót | Thêm bảng ghi danh nhỏ trong DWH và bước ETL; backend lấy môn từ ghi danh, LEFT JOIN điểm. Không nhét điểm giả vào bảng điểm. | ☑ |
| 10 | Chỉ 173 môn CNTT không đủ | Dùng toàn bộ danh sách khóa học; mỗi sinh viên chỉ thấy môn đã ghi danh. | ☑ |
| 11 | Điểm thiếu phạm vi toàn trường | Không xin thêm. Có đầu điểm nhưng giá trị NULL → “Chưa có điểm”; thiếu đầu điểm tổng kết → “Thiếu dữ liệu điểm”. Không đổi thành 0. | ☑ |
| 12 | Ghi danh trùng | Một sinh viên–môn một dòng; còn quyền nếu ít nhất một ghi danh hợp lệ và đáp ứng điều kiện truy cập khác. | ☑ |
| 13 | Ghi danh hết hạn/đình chỉ | Giữ lịch sử môn/điểm còn lưu; chỉ nhắc bài/deadline ở môn hiện còn quyền truy cập. | ☑ |
| 14 | Xác định năm học | Lấy từ danh mục môn thật, không từ ngày chấm; không xác định được thì chỉ hiện trong “Tất cả”. | ☑ |
| 15 | Bộ lọc năm học | Mặc định tất cả; danh sách môn và điểm trung bình cùng đổi theo năm chọn. | ☐ |
| 16 | Bài nhóm thiếu dữ liệu thành viên | Vẫn hiện bài/hạn khi đủ quyền; có điểm cá nhân hoặc trạng thái xác định được thì hiện, không rõ thì “Không có kết quả”. Thành viên tự trao đổi. | ☐ |
| 17 | Bài nhóm làm sai thống kê | Không suy kết quả một người cho cả nhóm; trạng thái chưa xác định không tính chưa nộp/quá hạn/tỷ lệ đúng hạn. | ☐ |
| 18 | Điểm NULL khác điểm 0 | NULL hiện “Chưa có điểm”, không tính trung bình/xếp loại/cảnh báo; 0 thật vẫn tính. | ☑ |
| 19 | Điểm đang ẩn | Theo quyết định: dùng cả điểm ẩn trong demo nội bộ; công bố cho sinh viên thật cần được cho phép. | ☑ |
| 20 | Điểm âm/thang không hợp lệ | Không ép về 0/10 hoặc mặc định thang thiếu thành 100; loại khỏi tính toán, hiện “Chưa có điểm”, ghi log. | ☑ |
| 21 | Chuẩn hóa điểm | Tận dụng công thức ETL đã có: điểm / điểm tối đa × 10, chỉ với thang số hợp lệ. Không tự đổi scale chữ. | ☑ |
| 22 | GPA chưa đúng bản chất | Đổi thành “Điểm trung bình”: trung bình cộng điểm tổng kết hợp lệ đã quy về 10; không gọi GPA tín chỉ chính thức. | ☑ |
| 23 | Ngưỡng điểm không thống nhất | A ≥8,5; B ≥7; C ≥5,5; D ≥4; F <4. Quy đổi 4/3/2/1/0 khi cần; bỏ cảnh báo <5 và kết luận học lực không có căn cứ. | ☑ |
| 24 | Làm tròn nâng hạng | 8,45 giữ 8,45 và xếp B; xếp trên điểm chưa làm tròn hiển thị, không làm tròn để nâng hạng. | ☑ |
| 25 | Dashboard nhiều chữ | Giữ khung hiện có; bỏ lớp/quiz; ưu tiên điểm số + A/B/C/D/F, không chú thích dài hoặc nhãn “Dưới ngưỡng đạt”. | ☐ |
| 26 | Bài tập/section bị ẩn | Loại khỏi danh sách, deadline và thống kê nếu bài hoặc section chứa bài đang ẩn. | ☑ |
| 27 | Bài có điều kiện truy cập | Chỉ hiện/tính khi chứng minh được sinh viên có quyền, xét cả bài và section. Không đạt hoặc không đủ dữ liệu thì bỏ qua. | ☐ |
| 28 | Thiếu metadata hoạt động | Không coi là được phép hoặc không có bài. Hiện “Thiếu dữ liệu bài tập” khi phù hợp. | ☐ |
| 29 | Ngày tính deadline | Dùng ngày giờ thực tế, thống nhất `Asia/Ho_Chi_Minh`; không dịch deadline lịch sử sang ngày mới. | ☑ |
| 30 | Gia hạn riêng | Dùng hạn chung; chấp nhận chưa xét gia hạn cá nhân/nhóm. | ☑ |
| 31 | Bài chưa mở nộp | Nếu được phép xem thì hiện “Chưa mở nộp”; chưa tính bài cần nộp/deadline khẩn. | ☑ |
| 32 | Bản nháp | Chỉ `submitted` là đã nộp; `draft` hiện “Bản nháp”, vẫn nhắc hạn khi đủ điều kiện. | ☑ |
| 33 | Nhiều lần nộp/chấm | Một sinh viên–bài một dòng: lần nộp mới nhất và điểm đúng attempt; không gắn điểm cũ sang lần mới. | ☑ |
| 34 | Bài không có hạn | Vẫn hiện trạng thái/điểm, ghi “Không có hạn nộp”; không tính deadline khẩn/quá hạn/tỷ lệ đúng hạn. | ☑ |
| 35 | KPI cốt lõi | Điểm trung bình; deadline trong 48 giờ; đúng hạn = bài cá nhân đã nộp đúng hạn / bài cá nhân đã nộp có hạn hợp lệ. Không coi là tỷ lệ hoàn thành. | ☑ |
| 36 | KPI thiếu dữ liệu | Có phần tính được thì hiện kết quả phần đó, không nhãn “Dữ liệu một phần”; không đủ mẫu thì `--`. Chỉ hiện 0 khi tính được kết quả bằng 0. | ☑ |
| 37 | HTML và ký tự nguồn | Hiển thị tên môn/bài/user bằng văn bản an toàn, giữ tiếng Việt; chỉ xử lý HTML có kiểm soát khi cần, không sửa nguồn. | ☑ |
| 38 | Bảo vệ hệ thống cũ | Sao lưu có kiểm chứng trước thay đổi; chỉ dựng `moodledb_v2` và `lms_datawarehouse_v2`, không ghi nghiệp vụ vào DB cũ. | ☑ |
| 39 | DWH v2 ban đầu | Tạo cấu trúc phù hợp, để rỗng; chỉ nạp ETL sau khi nguồn v2 được kiểm tra. | ☑ |
| 40 | Dữ liệu thật/giả xung đột | Dữ liệu giáo viên ưu tiên cao nhất, giữ ID thật; không ghép nghiệp vụ giả theo ID trùng/tên và không bịa dữ liệu lấp thiếu. | ☑ |
| 41 | Tương thích Moodle | Tận dụng cấu trúc/nền cùng phiên bản đã xác minh; chỉ giữ phần tương thích, không kéo dữ liệu giả hoặc script seed/fix cũ vào nguồn thật. | ☑ |
| 42 | Quan hệ thiếu/mâu thuẫn | Kiểm tra khóa nối; cách ly/loại có kiểm soát, không tự gán người/môn khác; ghi log và giữ CSV gốc. | ☑ |
| 43 | Moodle v2 cách ly | Container, cấu hình, cookie, tài khoản DB và moodledata riêng; thử nghiệm nội bộ trước khi chuyển ứng dụng. | ☑ |
| 44 | CSV không phải backup Moodle đầy đủ | Kiểm tra schema/context/quyền/plugin/file; không cam kết mọi chức năng hoạt động chỉ vì nối được ID. | ☐ |
| 45 | Môn thiếu cấu trúc vận hành | Giữ thông tin môn thật; chỉ phục hồi activity kiểm chứng được. Môn thiếu dữ liệu thì ẩn ở Moodle thử nghiệm, vẫn giữ nguồn cho ETL/dashboard. | ☑ |
| 46 | Thiếu file tài liệu/bài nộp | Không ghép file giả; giữ điểm/trạng thái thật; chỉ tạo liên kết tải khi xác minh được file tương ứng. | ☑ |
| 47 | Quản trị v2 | Admin kỹ thuật riêng, ID không trùng, mật khẩu mạnh; đánh dấu tài khoản hạ tầng và loại khỏi dữ liệu/thống kê sinh viên. | ☑ |
| 48 | Email thật bị gửi ngoài ý muốn | Chặn email ra ngoài trên Moodle thử nghiệm, gồm thông báo/khôi phục mật khẩu; giữ nguyên địa chỉ nguồn, kiểm soát tác vụ nền. | ☑ |
| 49 | Nghiệm thu và nạp lại | Kiểm tra toàn luồng, coverage/quyền/phép tính; ETL chạy lại không trùng, không xóa dữ liệu tốt trước khi xác minh nguồn; tick theo kết quả thật. | ☑ |

## Thứ tự công việc

1. Kiểm kê nguồn và mapping, không sửa dữ liệu.
2. Sao lưu kiểm chứng; dựng nguồn/Moodle v2 và DWH v2 rỗng.
3. ETL/DWH v2: ghi danh, điểm, bài tập, coverage và kiểm thử.
4. Backend: truy vấn, quyền và KPI; giữ endpoint khi có thể.
5. Dashboard: sửa gọn trên giao diện hiện tại, kiểm tra sáng/tối ở 1366/768/375 px.
6. Nghiệm thu toàn luồng, rollback và dọn tài nguyên tạm đúng phạm vi.
7. Xét “Điểm thành phần” sau cùng.

## Nguyên tắc làm việc

- Chỉ người dùng thực hiện Git/GitHub; agent không tự commit/push hoặc thao tác lịch sử.
- Mỗi lần chỉ làm phạm vi được giao; ưu tiên ít sửa, không tạo hàng loạt file phụ không cần thiết.
- Không đưa CSV thật, credentials, backup hoặc moodledata lên GitHub.
- Dọn file/tài nguyên tạm do agent tạo; giữ nguồn, công việc gốc và thành phần cần cho bước sau. Không prune/xóa rộng.
- Chưa kiểm chứng được thì nói rõ, không đánh dấu hoàn thành hoặc dùng dữ liệu giả để che thiếu sót.
