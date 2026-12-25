# Realtime Translator

Dịch hội thoại Nhật ↔ Việt qua microphone, hiển thị phụ đề, tóm tắt cuộc họp và lưu vào PostgreSQL. Backend Spring Boot chạy trên JDK 25; frontend React chạy trong Chrome hoặc Edge.

## Chạy trên máy local

Yêu cầu: JDK 25, Node.js/npm và PostgreSQL 16 (hoặc Docker Desktop).

```powershell
docker compose up -d

$env:JAVA_HOME = 'C:\Users\KhoiPG\.jdks\openjdk-25'
$env:GEMINI_API_KEY = 'your-key'
cd backend
.\mvnw.cmd spring-boot:run
```

Mở terminal khác:

```powershell
cd frontend
npm ci
npm run dev
```

Mở `http://localhost:5173`, cho phép microphone, rồi bắt đầu phiên. Nút tạm dừng ngừng thu âm; nút tóm tắt yêu cầu tổng hợp nội dung; nút kết thúc lưu các câu còn lại. Backend mặc định ở `http://localhost:8080`; frontend dùng WebSocket `/ws/audio` cho audio và kết quả.

Nếu dùng PostgreSQL có sẵn, cấu hình `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`. Các giá trị mặc định là `jdbc:postgresql://localhost:5432/realtime_translator`, `postgres`, `postgres`. Flyway tự tạo schema khi khởi động. Trên Linux/macOS dùng `./mvnw` thay cho `mvnw.cmd` và đặt `JAVA_HOME` theo máy.

## Ứng dụng desktop (Windows)

Bản desktop (Tauri) mở giao diện web trong cửa sổ riêng và thêm một cửa sổ phụ đề nổi, luôn nằm trên các ứng dụng khác.

### Dùng bản đã cài

Bộ cài kèm sẵn backend và Java, nên máy dùng chỉ cần [Docker Desktop](https://www.docker.com/products/docker-desktop/) để chạy database. Khi mở, ứng dụng tự làm lần lượt:

1. Dùng luôn backend nếu đã có ở địa chỉ trong "Cài đặt".
2. Nếu cổng 5432 chưa có gì chạy, bật Docker Desktop và database. Lần đầu cần mạng để tải PostgreSQL.
3. Chạy backend kèm theo. Đóng ứng dụng thì backend lưu các cuộc họp đang mở rồi tự dừng; database vẫn chạy trong Docker.

Lần đầu, mở "Cài đặt", chọn Gemini hoặc Groq và dán API key. Key được giữ trong Windows Credential Manager. Có thể bỏ qua bước này nếu Windows đã có biến môi trường `GEMINI_API_KEY`, hoặc `GROQ_ENABLED` và `GROQ_API_KEY`.

- Database dùng chung dữ liệu với lệnh `docker compose up -d` chạy từ thư mục tên `realtime-translating`. Nếu trước đây bạn chạy từ thư mục tên khác, hãy bật database cũ trước khi mở ứng dụng để dùng tiếp dữ liệu cũ.
- Muốn dùng PostgreSQL riêng, đặt `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` trong biến môi trường của Windows; khi đó ứng dụng không đụng tới Docker.
- Nhật ký backend: `%LOCALAPPDATA%\app.lingualive.desktop\backend.log`, ghi mới mỗi lần khởi động.

### Chạy khi phát triển và tạo bộ cài

`npm run desktop` không kèm backend, vì vậy hãy tự chạy PostgreSQL và backend như phần trên.

Cần cài thêm: Rust 1.92 trở lên ([rustup](https://rustup.rs), toolchain MSVC; chạy `rustup update` nếu đã cài), [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) với mục "Desktop development with C++", và WebView2 (Windows 10/11 thường có sẵn).

```powershell
cd frontend
npm ci
npm run desktop         # chạy khi phát triển; tắt `npm run dev` trước vì dùng chung cổng 5173
npm run desktop:build   # tạo bộ cài trong src-tauri\target\release\bundle\nsis, cần JAVA_HOME trỏ tới JDK 25
```

Lần biên dịch đầu mất vài phút. Địa chỉ backend mặc định lấy từ `VITE_WS_URL` lúc build; đổi địa chỉ khác trong mục "Cài đặt" của ứng dụng.

Cửa sổ phụ đề: kéo để di chuyển, kéo cạnh để đổi cỡ, rê chuột vào để hiện các nút chỉnh cỡ chữ, ẩn/hiện câu gốc, độ đậm của nền và ẩn cửa sổ. `Ctrl+Alt+S` ẩn/hiện phụ đề. `Ctrl+Alt+L` khoá cửa sổ để chuột bấm xuyên qua, bấm lại để mở khoá. `Ctrl+Alt+M` đánh dấu câu mới nhất là quan trọng. Đóng cửa sổ chính sẽ thoát ứng dụng.

### Dịch cuộc họp online

Mục "Âm thanh cuộc họp" chọn loa hoặc tai nghe đang phát tiếng của người bên kia (Teams, Zoom, trình duyệt…). Mặc định là tắt, và phải bật lại mỗi lần mở ứng dụng. Khi bật, ứng dụng dịch riêng hai phía và ghi nhãn "Bạn" (micro) hoặc "Người khác" (âm thanh máy phát) trong phụ đề, lịch sử, file xuất và tóm tắt; nhiều người ở phía bên kia dùng chung một nhãn.

- Ứng dụng phải chạy trên chính máy đang mở cuộc họp. Nếu cuộc họp mở trên máy của bạn mà ứng dụng chạy qua Remote Desktop thì không thu được.
- Mọi âm thanh máy phát qua thiết bị đó đều được dịch, kể cả nhạc, video và tiếng thông báo, và được gửi tới Gemini hoặc Groq. Hãy báo trước cho người tham gia.
- Nên đeo tai nghe. Khi mở loa ngoài, micro có thể thu lại tiếng loa và tạo câu trùng.
- Hai phía được gửi riêng nên số request có thể tăng gần gấp đôi, cần lưu ý với gói Groq miễn phí.
- Không thu được nội dung có bảo vệ bản quyền, hoặc khi chương trình khác chiếm riêng thiết bị phát.

Nếu micro không hoạt động, kiểm tra Windows Settings > Privacy & security > Microphone và cho phép ứng dụng desktop dùng micro.

## Sử dụng Groq từ terminal

Có thể chọn Groq cho nhận dạng, dịch, tóm tắt và tiêu đề bằng biến môi trường trước khi khởi động backend:

```sh
export GROQ_ENABLED=true
export GROQ_API_KEY="your-key"
cd backend
./mvnw spring-boot:run
```

Các model mặc định là `whisper-large-v3-turbo`, `openai/gpt-oss-20b` và `openai/gpt-oss-120b`. Có thể chọn model khác bằng `GROQ_STT_MODEL`, `GROQ_TRANSLATION_MODEL` và `GROQ_SUMMARY_MODEL`. Groq áp dụng hạn mức theo tài khoản, xem mức hiện tại tại https://console.groq.com/settings/limits. Cấu hình này được đọc khi backend khởi động.

### Gói Groq miễn phí

Gói miễn phí giới hạn cả số lượt gọi lẫn thời lượng audio; xem mức của tài khoản tại https://console.groq.com/settings/limits. Để tiết kiệm lượt, frontend gộp các câu nói sát nhau thành một lượt gửi:

- `VITE_BATCH_PAUSE_MS` (mặc định `1500`): im lặng bao lâu thì gửi. Tính thêm khoảng 0,8 giây bộ phát hiện giọng nói cần để nhận ra câu đã dứt. Đặt `0` để gửi ngay từng câu.
- `VITE_BATCH_MAX_SECONDS` (mặc định `20`, từ 3 đến 28): độ dài tối đa của một lượt. Đoạn nói dài hơn được cắt ở chỗ yên nhất trong 5 giây cuối, kể cả khi người nói chưa dừng.

Đặt hai biến này trong `frontend/.env.local` rồi chạy lại `npm run dev`. Khoảng nghỉ cũng chỉnh được ngay trong mục "Cài đặt" (0 đến 5 giây), không cần build lại; giá trị đó được ưu tiên hơn `VITE_BATCH_PAUSE_MS`. Nếu hai người đổi lượt nhanh hơn khoảng nghỉ, câu tiếng Nhật và tiếng Việt có thể vào chung một lượt và bị nhận dạng sai; khi đó hãy giảm `VITE_BATCH_PAUSE_MS`. Khi Groq hoặc Gemini trả HTTP 429, backend chờ đúng thời gian dịch vụ yêu cầu (tối đa 30 giây) rồi thử lại; nếu phải chờ lâu hơn thì báo lỗi ngay.

## Cấu hình

Các khóa `app.*` nằm trong `backend/src/main/resources/application.yaml`: STT, translation, summary/title, silence, buffer, session queue, audio và WebSocket. `GEMINI_API_KEY` chỉ lấy từ môi trường; `GEMINI_BASE_URL` cho phép trỏ đến provider giả trong test. Frontend có cấu hình kết nối trong `frontend/.env.example`.

PCM đầu vào là mono 16 kHz, signed 16 bit little endian, base64 trong JSON. Session ID dài 8–64 ký tự chữ/số/`_`/`-`; sequence tăng dần trên mỗi kết nối. Chunk được xử lý tuần tự theo session. Nếu dịch thất bại, bản gốc vẫn được giữ. Tóm tắt cần ít nhất 3 câu và được kích hoạt thủ công hoặc sau 30 giây không nhận audio mới. Từ lần thứ hai trong cùng cuộc họp, tóm tắt tự động cần thêm ít nhất 10 câu mới (`app.summary.auto-min-new-entries`); bấm tay thì không giới hạn. Tóm tắt đang tạo khi phiên kết thúc vẫn được lưu vào lịch sử.

## Kiểm tra

```powershell
cd backend
.\mvnw.cmd verify

cd ..\frontend
npm ci
npm test
npm run build
```

Test mặc định sử dụng Gemini giả, không gọi API trả phí. Các bài integration PostgreSQL dùng Docker hoặc một database thử nghiệm riêng qua `TEST_DATABASE_URL`, `TEST_DATABASE_USERNAME`, `TEST_DATABASE_PASSWORD`. Chỉ trỏ các biến này đến database dành riêng cho test vì các bài kiểm tra tạo và xóa dữ liệu. Nếu cả Docker và URL thử nghiệm đều không có, các bài DB được đánh dấu skip rõ ràng.

```powershell
$env:TEST_DATABASE_URL = 'jdbc:postgresql://127.0.0.1:5432/realtime_translator_test'
$env:TEST_DATABASE_USERNAME = 'postgres'
$env:TEST_DATABASE_PASSWORD = 'postgres'
cd backend
.\mvnw.cmd verify
```

Các bài WebSocket integration chạy backend thật với Gemini giả và kiểm tra các dòng DB sau khi đóng session. Xem `frontend/README.md` cho kiểm thử trình duyệt và cấu hình E2E.

Để chạy E2E trình duyệt với backend thật nhưng không gọi Gemini, khởi động test harness trong terminal riêng. Harness chạy WebSocket ở port 8081 và endpoint kiểm tra persistence chỉ bind loopback ở port 8082:

```powershell
$env:JAVA_HOME = 'C:\Users\KhoiPG\.jdks\openjdk-25'
$env:TEST_DATABASE_URL = 'jdbc:postgresql://127.0.0.1:5432/realtime_translator_test'
$env:TEST_DATABASE_USERNAME = 'postgres'
$env:TEST_DATABASE_PASSWORD = 'postgres'
cd backend
.\scripts\start-full-stack-test-server.ps1
```

Sau khi thấy `FULL_STACK_READY`, chạy ở terminal khác:

```powershell
cd frontend
$env:E2E_BACKEND_WS_URL = 'ws://127.0.0.1:8081/ws/audio'
$env:E2E_VERIFY_URL = 'http://127.0.0.1:8082/verify'
npm run e2e:full
```

`backend/scripts/verify-db-outage-recovery.ps1` kiểm tra mất DB giữa phiên và phục hồi không mất/trùng message. Script này chủ động stop/start PostgreSQL bằng `pg_ctl`, vì vậy chỉ dùng với cluster test tạm, độc lập, nằm dưới thư mục temp; không trỏ đến database dùng chung hoặc database chứa dữ liệu cần giữ. Khi harness đang chạy với cluster đó:

```powershell
.\scripts\verify-db-outage-recovery.ps1 -PostgresRoot "$env:TEMP\my-isolated-pg16"
```

Kết quả đạt phải có một meeting, đúng bốn message theo thứ tự, `endedAt` và title; script luôn thử khởi động lại PostgreSQL trong `finally` nếu phép thử gặp lỗi.

## Từ điển thuật ngữ

Mục "Từ điển thuật ngữ" lưu tối đa 100 cặp Nhật ↔ Việt cho tên riêng và từ chuyên ngành, dùng cho cả hai chiều. Thay đổi có hiệu lực từ câu tiếp theo, kể cả khi đang họp; các cuộc họp đã lưu không đổi. Muốn sửa một cặp thì xóa rồi thêm lại.

- Dịch và tóm tắt chỉ gửi kèm những từ xuất hiện trong nội dung. Nhận dạng giọng nói bằng Gemini gửi kèm toàn bộ từ điển.
- Khi dùng Groq, bước nhận dạng giọng nói không dùng từ điển: gợi ý cho Whisper nên cùng ngôn ngữ với câu nói, mà ứng dụng chưa biết trước câu đó là tiếng Nhật hay tiếng Việt.
- Từ điển giúp AI dịch thống nhất hơn nhưng không bảo đảm đúng mọi lần. Nội dung được gửi tới Gemini hoặc Groq, vì vậy không nhập thông tin mật.

## Gợi ý câu trả lời

Dưới phần phụ đề, gõ ý muốn nói bằng tiếng Việt để nhận vài câu tiếng Nhật, từ trang trọng đến thông thường, kèm cách đọc romaji. Trong khi họp, 10 câu gần nhất được gửi kèm làm ngữ cảnh; từ điển thuật ngữ cũng được áp dụng. Mỗi lần bấm là một lượt gọi AI, dùng model của phần tóm tắt. AI có thể diễn đạt sai ý, nên kiểm tra lại các câu quan trọng trước khi nói.

## Hỏi đáp về cuộc họp

Mở một cuộc họp trong lịch sử và gõ câu hỏi, ví dụ "Hạn chốt là khi nào?". Câu trả lời kèm các câu gốc làm căn cứ để đối chiếu. Mỗi câu hỏi là một lượt gọi AI gửi kèm nội dung cuộc họp (tối đa 1000 câu cuối), độc lập với câu hỏi trước và không được lưu lại. Transcript hết hạn sau 90 ngày thì không hỏi được nữa.

## Đánh dấu câu quan trọng

Bấm ☆ ở câu cần nhớ, hoặc nhấn `Ctrl+Alt+M` để đánh dấu câu mới nhất. Trên ứng dụng desktop, phím này dùng được cả khi đang ở cửa sổ khác như Teams; trên trình duyệt thì trang phải đang được chọn. Câu đã đánh dấu có dấu ★ trong phụ đề, lịch sử và file xuất, được ưu tiên khi tóm tắt, và lịch sử có ô lọc riêng. Chỉ đánh dấu hoặc bỏ dấu được trong khi phiên còn chạy.

## Lịch sử cuộc họp

Màn hình lịch sử hiển thị các cuộc họp đã kết thúc cùng transcript và tóm tắt đã lưu. Bạn có thể sao chép, tải TXT hoặc Markdown và dùng hộp thoại in để lưu PDF. Khi chạy Vite ở chế độ phát triển, các yêu cầu `/api` được chuyển đến backend local cổng 8080.

Job dọn transcript sau 90 ngày được tắt mặc định. Sau khi kiểm tra trên bản sao của dữ liệu, đặt `APP_RETENTION_ENABLED=true` để chạy mỗi ngày lúc 03:00 theo múi giờ máy chủ. Job giữ metadata và tóm tắt, đồng thời đánh dấu các cuộc họp có transcript đã được xóa.

## Phạm vi hiện tại

Ứng dụng chạy một backend instance; transcript được giữ trong RAM suốt phiên và ghi vào DB theo batch. Mất kết nối kết thúc meeting, kết nối lại bắt đầu session mới. Một lần ghi DB thất bại giữ buffer để retry trong tiến trình đang chạy. Tắt backend bình thường sẽ lưu mọi cuộc họp đang mở; nếu tiến trình bị crash hoặc bị kill thì có thể mất các câu chưa ghi, thường dưới 10 câu (`app.buffer.flush-threshold`). Cuộc họp bị ngắt như vậy được đóng ở lần khởi động sau và vẫn hiện trong lịch sử. Vì bước này đóng mọi cuộc họp còn mở, không chạy hai backend trên cùng một database. Dữ liệu đã ghi được giữ trong volume PostgreSQL.

Chưa có TTS, đăng nhập hay nhận ra từng người nói; chỉ phân biệt được hai phía của cuộc họp online trên ứng dụng desktop. Dùng HTTPS/WSS khi triển khai ngoài localhost và cấu hình `app.websocket.allowed-origins` phù hợp. Log transcript mặc định tắt; profile `local` có SQL parameter tracing phục vụ debug nên chỉ bật với dữ liệu thử nghiệm.
