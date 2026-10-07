# ClassDeck — Kế hoạch & tiến độ

Cập nhật: 2026-10-07 (xong M2)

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

### ⏭ M3 — Quản lý thư viện
- [ ] Mô tả, cấp độ A1–C2, kỹ năng, tag; thư mục 2 cấp
- [ ] Tìm kiếm FTS5, lọc, sắp xếp, yêu thích, phân trang
- [ ] Nhân bản bài; thùng rác (khôi phục trong 30 ngày, tự dọn file)

### M4 — Playlist / Buổi học
- [ ] Tạo buổi học, thêm bài, kéo thả sắp xếp, ghi chú giáo viên
- [ ] Trình chiếu playlist: Next/Prev, thanh tiến độ tự ẩn, clicker (PageUp/PageDown khi bài không dùng phím đó, Shift+←/→)
- [ ] Cửa sổ "Presenter notes" riêng (không lên TV)

### M5 — Chia sẻ
- [ ] Chia sẻ theo email: Xem / Được sửa; mục "Shared with me"; thông báo trong app + email
- [ ] "Save a copy" (fork)
- [ ] Link công khai read-only: bật/tắt, hạn hết hạn, thu hồi
- [ ] (Tùy chọn) Thư viện chung của trường
- [ ] Test ma trận quyền đầy đủ

### M6 — Admin, hồ sơ, vận hành
- [ ] Admin: chế độ đăng ký (open/invite/closed), link mời + email, tạo tài khoản, khóa/mở, reset mật khẩu, quota, xem audit log
- [ ] Hồ sơ: tên, đổi mật khẩu, avatar; quên mật khẩu qua email
- [ ] Rà soát accessibility; E2E luồng đầy đủ dán → lưu → chiếu → chia sẻ → người khác mở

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
- `REGISTRATION_MODE` mặc định `open` để giáo viên tự đăng ký; nên chuyển sang `invite` sau khi mọi người đã vào (UI admin ở M6, hiện chỉnh qua `.env`).
