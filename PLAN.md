# ClassDeck — Kế hoạch & tiến độ

Cập nhật: 2026-10-08 (xong MVP — M1 đến M6)

## Quyết định đã chốt
- Triển khai: Linux VM + domain + HTTPS sau reverse proxy (Caddy/Nginx/NPM).
- Nội dung bài phục vụ từ **subdomain riêng** (`CONTENT_URL`), app ở `APP_URL`.
- Quy mô: < 30 giáo viên → SQLite + 1 container.
- Frontend: React + Vite + Tailwind. Backend: Fastify + better-sqlite3, TypeScript.
- Có SMTP (dùng từ M5/M6: mời, quên mật khẩu, báo chia sẻ).
- Thiết bị chiếu chính: laptop cắm HDMI (Chrome/Edge, bàn phím/clicker).

## Milestones

### ✅ M1 — Khung + auth + bài cơ bản + sandbox + trình chiếu
- [x] Monorepo `server/` + `web/`, config qua biến môi trường (bắt buộc secret ở production)
- [x] SQLite (WAL) + migration tự động
- [x] Đăng ký / đăng nhập / đăng xuất; tài khoản đầu tiên là admin; argon2id; session DB, cookie `__Host-` httpOnly SameSite=Lax
- [x] CSRF token + kiểm tra Origin; rate limit theo IP + khóa tạm theo tài khoản (5 lần sai/15 phút)
- [x] Helmet + CSP chặt cho app; audit log (đăng ký, đăng nhập, tạo/xóa bài)
- [x] Tạo bài: dán code (nút "Paste from clipboard"), upload `.html`; tự lấy tiêu đề từ `<title>`
- [x] Xem, sửa (textarea + preview trực tiếp), xóa (xóa mềm), chọn chế độ hiển thị
- [x] Kho file theo nội dung (sha256, chống trùng) + phiên bản (giữ N bản)
- [x] Content server riêng: URL ký HMAC có hạn, CSP `sandbox`, allowlist CDN, không cookie, không API
- [x] Bridge script: shim localStorage, chuyển phím/hoạt động chuột lên presenter, ẩn con trỏ
- [x] Preview bản nháp chạy trên content origin (cùng mức cô lập)
- [x] Cảnh báo khi bài dùng tài nguyên ngoài / host không nằm trong allowlist
- [x] Present mode: fullscreen, Wake Lock, ẩn chuột + toolbar sau 3s, Auto/Fit/Fill, zoom, Esc để thoát
- [x] 3 bài mẫu (flashcard, quiz, matching) tự thêm cho mỗi tài khoản mới
- [x] Dark mode
- [x] Dockerfile + docker-compose + `.env.example`, `docs/DEPLOY.md` (Caddy/Nginx/NPM/IIS)
- [x] Script backup/restore
- [x] Test: 25 test API (Vitest) + 3 E2E (Playwright), gồm test JS trong bài không đọc được cookie/API

**Chưa kiểm chứng:** `docker compose build` (máy dev không có Docker).

### ✅ M2 — Trình soạn thảo + zip + phiên bản
- [x] CodeMirror 6 (highlight HTML/CSS/JS, dark mode, tải lười để thư viện/trình chiếu không nặng thêm)
- [x] Tự động lưu nháp lên server (1,5s sau khi ngừng gõ); mở lại thấy "You have unsaved changes" → Restore/Discard
- [x] Upload `.zip`: đọc trong RAM, không giải nén ra đĩa; chặn `..`/đường dẫn tuyệt đối/symlink/zip mã hóa; giới hạn số file, tổng dung lượng thật sau giải nén, tỉ lệ nén (zip bomb); bỏ qua & báo file không được phép; tự bỏ thư mục gốc chung
- [x] Quota dung lượng theo user (hiện "x of 1 GB used" ở thư viện)
- [x] Sửa trang chính của bài nhiều file (ảnh/css/js giữ nguyên, preview vẫn tải đúng tài nguyên)
- [x] "Upload new version" (.html/.zip) cho bài có sẵn
- [x] Lịch sử phiên bản: danh sách, xem trước, khôi phục (khôi phục = tạo bản mới, nên hoàn tác được)
- [x] Dọn file không còn dùng (GC hằng giờ, có thời gian ân hạn 1h)
- [x] Ảnh bìa: tự chụp từ bài (trong sandbox, bằng modern-screenshot) hoặc upload PNG/JPEG/WebP; bài mẫu có sẵn ảnh bìa
- [x] Test: 45 test API (thêm zip-slip, symlink, zip bomb, khai man kích thước, quota, phiên bản, IDOR phiên bản, GC, ảnh bìa, nháp) + 6 E2E

### ✅ M3 — Quản lý thư viện
- [x] Cấp độ/lớp (chọn nhiều): A1, A2, B1, B2, C1, C2, **Pre-IELTS, IELTS, Kids, Young, iTalks**; kỹ năng (chọn nhiều); tag tự do (gợi ý từ tag đã dùng); mô tả
- [x] Thư mục 2 cấp: tạo, đổi tên, xóa (bài bên trong được giữ, chuyển về "Not in a folder"); xem thư mục cha gồm cả bài trong thư mục con; tạo bài mới thẳng vào thư mục đang xem
- [x] Tìm kiếm full-text (SQLite FTS5) trên tiêu đề, mô tả, tag; không phân biệt dấu ("tieng viet" tìm ra "tiếng Việt"), tìm theo tiền tố ("anim" → "animals")
- [x] Lọc theo cấp độ / kỹ năng / tag / yêu thích; sắp xếp (mới sửa, mới tạo, A–Z, phù hợp nhất); bộ lọc nằm trên URL (back/forward, chia sẻ link được)
- [x] Phân trang + cuộn vô hạn (48 bài/lần)
- [x] Yêu thích (theo từng người, sẵn cho M5 chia sẻ)
- [x] Nhân bản bài (không tốn thêm dung lượng)
- [x] Thùng rác: xóa → toast "Undo"; trang Trash: khôi phục / xóa vĩnh viễn / dọn sạch; tự xóa sau 30 ngày; bài trong thùng rác ngừng được phục vụ ngay
- [x] Sidebar thư mục (desktop) / hộp thoại "Folders" (điện thoại)
- [x] Bài mẫu được gắn sẵn cấp độ, kỹ năng, tag
- [x] Test: 60 test API (+ tìm kiếm, lọc, phân trang, thư mục & IDOR thư mục, yêu thích, nhân bản, thùng rác) + 8 E2E

### ✅ M4 — Lesson plans (Buổi học)
- [x] Tạo/đổi tên/mô tả/xóa/nhân bản lesson plan; danh sách có ảnh ghép từ bìa các bài
- [x] Thêm bài: hộp thoại chọn nhiều bài (tìm kiếm, thứ tự theo lúc chọn); hoặc từ menu ⋯ của bài / trang chi tiết: "Add to lesson plan…" (kể cả tạo plan mới)
- [x] Kéo thả sắp xếp (chuột, cảm ứng, bàn phím Space + mũi tên) + nút lên/xuống
- [x] Ghi chú giáo viên theo từng bài, tự lưu
- [x] Bài trong plan là tham chiếu: sửa bài gốc → plan thấy ngay; bài vào thùng rác → hiện "In the trash", bỏ qua khi chiếu; xóa hẳn → tự rời plan
- [x] Trình chiếu plan: thanh tiến độ tự ẩn (bấm vào từng đoạn để nhảy), Next/Prev; **PageDown/PageUp** (clicker) chuyển bài khi bài không dùng phím đó; **Shift+→/←** luôn chuyển; nút ▶ "Present from here" trên từng bài; reload giữ vị trí
- [x] Cửa sổ "Presenter notes": ghi chú bài hiện tại, bài kế tiếp, đồng hồ, thời gian đã chiếu, điều khiển Next/Prev/nhảy bài — đồng bộ qua BroadcastChannel (không qua server); mở từ trình chiếu không làm mất buổi chiếu khi Chrome thoát fullscreen
- [x] Thanh điều hướng có "Lesson plans" (cả trên điện thoại)
- [x] Test: 66 test API (+ plan CRUD, thứ tự, ghi chú, bài trong thùng rác, giới hạn 100 bài, IDOR plan & item) + 9 E2E

### ✅ M5 — Chia sẻ
- [x] Chia sẻ bài theo email với quyền **Can view** / **Can edit**; đổi quyền, thu hồi; người nhận tự gỡ khỏi danh sách của mình
- [x] Quyền tập trung một chỗ (`lessonPermission`): chủ → được chia sẻ (sửa/xem) → thư viện chung (xem). Người sửa không xóa bài, không quản lý chia sẻ, không thấy thư mục của chủ
- [x] "Shared with me", "School library" trên sidebar; thẻ bài ghi "by <chủ bài>"; menu theo quyền
- [x] **Save a copy** (fork) — bản sao độc lập, tính vào dung lượng người lưu
- [x] Thông báo trong app (chuông trên đầu trang, tự cập nhật mỗi phút) + **email** qua SMTP (gửi nền, lỗi chỉ ghi log, nội dung được escape)
- [x] **Link công khai** cho bài và lesson plan: không cần đăng nhập, trang "Start" rồi vào toàn màn hình; hạn 1/7/30/90 ngày hoặc không hạn; "New link" làm link cũ hết hiệu lực; "Turn off link". Mỗi lần mở đều kiểm tra lại: còn hạn, người tạo chưa bị khóa, bài chưa vào thùng rác. Link plan **không bao giờ** lộ ghi chú giáo viên
- [x] **Thư viện chung của trường** (`SCHOOL_LIBRARY=true` mặc định): chủ bài tự publish/unpublish
- [x] Token link công khai bị che trong log server; rate limit cho trang công khai và thao tác chia sẻ
- [x] Bài được chia sẻ dùng được trong lesson plan của người nhận; bị thu hồi → hiện "no longer available", bỏ qua khi chiếu
- [x] Test: 80 test API (+ ma trận quyền owner/edit/view/none, link hết hạn/thu hồi/tạo lại/chủ bị khóa/bài trong thùng rác, thư viện chung bật/tắt, email & escape, favorites, log không lộ token) + 11 E2E

### ✅ M6 — Quản trị, hồ sơ, vận hành
- [x] **Administration** (`/admin`, chỉ admin): Overview (số giáo viên, bài, plan, dung lượng đĩa) · People · Settings · Activity
- [x] Chế độ đăng ký: *Anyone with the address* / *Closed* — chỉ admin thêm tài khoản (lưu trong DB; biến môi trường chỉ là giá trị ban đầu)
- [x] Tạo tài khoản thủ công + link đặt mật khẩu; admin **không bao giờ thấy mật khẩu**
- [x] Khóa/mở khóa (đăng xuất ngay mọi thiết bị, link công khai của người đó ngừng), đổi vai trò, quota; không thể tự khóa/tự hạ quyền, luôn còn ≥1 admin
- [x] Link đặt lại mật khẩu do admin tạo (3 ngày; link mới vô hiệu link cũ)
- [x] Thư viện chung bật/tắt trên giao diện
- [x] Sửa danh sách cấp độ/lớp & kỹ năng: thêm, đổi tên (bài đang gắn nhãn đổi theo), sắp xếp, xoá (gỡ khỏi bài)
- [x] Nhật ký hoạt động: lọc theo người & loại, xem dần; đăng nhập sai được tô đỏ
- [x] Hồ sơ: tên, ảnh đại diện (PNG/JPEG/WebP ≤1 MB), đổi mật khẩu (đăng xuất thiết bị khác)
- [x] Quên mật khẩu qua email (link 1 giờ, trả lời giống nhau dù email có tồn tại hay không)
- [x] Token mời/đặt mật khẩu chỉ lưu dạng hash; che trong log
- [x] Accessibility: quét **axe** tự động (sáng & tối) trên thư viện, soạn bài, chi tiết, plan, hồ sơ, thùng rác, đăng nhập/đăng ký/quên mật khẩu và 5 tab quản trị — 0 lỗi mức serious/critical. Sửa: nhãn ô nhập không còn dính chữ gợi ý (aria-describedby), tương phản màu đỏ/xanh/placeholder
- [x] Lệnh `test-email` kiểm tra SMTP; tài liệu "First steps as administrator"
- [x] Test: 95 test API + 15 E2E (thêm quản trị, hồ sơ, accessibility)

**Chưa kiểm chứng trên máy dev:** `scripts/restore.sh` và healthcheck Docker (máy dev chưa cài Docker; image đã build & chạy được trên server test của bạn).

### ✅ Sau MVP — Xác nhận email khi đăng ký (2026-10-09)
- [x] Bỏ tính năng đăng ký bằng link mời (tab Invitations, trang /join); chế độ "Invited people only" → **Closed** (chỉ admin thêm tài khoản)
- [x] Đăng ký mới nhận **mã 6 số qua email**; tài khoản chỉ được tạo sau khi nhập đúng mã. Mã hết hạn 10 phút, sai 5 lần phải xin mã mới, gửi lại sau 60 giây, tối đa 5 mã/giờ/email; mã chỉ lưu dạng HMAC
- [x] Không cần mã: tài khoản admin đầu tiên; khi server chưa có SMTP; khi admin tắt (Settings → *Confirm email addresses at sign-up*). Tài khoản cũ coi như đã xác nhận; link đặt mật khẩu do admin gửi cũng tính là xác nhận
- [x] Ô nhập mã: bàn phím số trên điện thoại, tự gợi ý mã (one-time-code), dán cả câu từ email vẫn nhận, tự gửi khi đủ 6 số
- [x] Đăng ký bằng email đã có tài khoản: giữ như cũ (báo "email đã tồn tại")
- [x] Test: 103 test API (+ luồng mã, hết hạn, khóa sau 5 lần, giới hạn gửi, tắt/bật) + 16 E2E (đọc mã từ hộp thư giả chỉ có khi chạy test)

## Mở rộng sau MVP (thứ tự đề xuất)
1. Trang **Prompt mẫu** cho giáo viên vibe-code (rẻ, giảm bài lỗi ngay từ đầu)
2. **Xuất bài** `.html` / `.zip`
3. **Đồng hồ đếm ngược/stopwatch + random name picker** trong present mode
4. **QR / mã 6 số mở trên TV + điện thoại làm remote** (WebSocket)
5. **Offline**: tải và lưu kèm tài nguyên CDN khi lưu bài (đáng tin hơn Service Worker trong iframe sandbox)
6. Template bài mẫu · 7. Import hàng loạt · 8. Danh sách học sinh theo lớp · 9. Thống kê sử dụng · 10. Nhật ký lớp học · 11. API token cá nhân · 12. Đăng nhập Google/Microsoft (OIDC)

## Ghi chú thiết kế
- `localStorage` trong bài là bộ nhớ tạm (mất khi tải lại trang), vì iframe sandbox không có storage thật. Đổi lại các bài không đọc được dữ liệu của nhau.
- `connect-src` của bài mặc định chỉ cho các CDN trong allowlist; bài gọi API ngoài (từ điển, TTS…) cần admin thêm host vào `CONTENT_CONNECT_ALLOWLIST`.
- Ảnh bìa tự động là ảnh chụp lúc mở trang chi tiết bài (sau khi lưu). Bài cần bấm mới hiện nội dung thì ảnh chụp là màn hình đầu tiên; muốn đẹp hơn thì upload ảnh.
- Chia sẻ theo email chỉ với người **đã có tài khoản**; người mới thì tự đăng ký (chế độ Open) hoặc admin thêm tài khoản (People → Add a teacher). Hệ quả nhỏ: giáo viên có thể biết một email đã có tài khoản hay chưa — chấp nhận được trong một trường.
- Link công khai lưu token dạng rõ trong DB để giáo viên copy lại được; ai đọc được file DB thì cũng đã đọc được toàn bộ bài giảng.
- Cửa sổ ghi chú chỉ hữu ích khi TV là màn hình *mở rộng* (Windows: Win+P → Extend). Nếu laptop *nhân bản* màn hình lên TV thì học sinh cũng thấy cửa sổ ghi chú.
- Danh sách cấp độ/kỹ năng hiện nằm trong `server/src/lessons/taxonomy.ts`; M6 sẽ cho admin sửa trên giao diện.
- `REGISTRATION_MODE` mặc định `open` để giáo viên tự đăng ký; nên chuyển sang *Closed* trong Administration → Settings sau khi mọi người đã vào.
