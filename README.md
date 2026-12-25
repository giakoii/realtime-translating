<div align="center">

<img src="frontend/src-tauri/icons/128x128.png" width="88" alt="Biểu tượng LinguaLive">

# LinguaLive

**Phiên dịch hội thoại Nhật ↔ Việt theo thời gian thực, có phụ đề nổi, tóm tắt và lịch sử cuộc họp.**

![Java 25](https://img.shields.io/badge/Java-25-437291)
![Spring Boot 4](https://img.shields.io/badge/Spring_Boot-4.1-6DB33F)
![React 19](https://img.shields.io/badge/React-19-149ECA)
![Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1)

<img src="assets/readme/main.png" width="920" alt="Màn hình chính: phụ đề song ngữ ở bên trái, tóm tắt và việc cần làm ở bên phải">

</div>

LinguaLive nghe micro hoặc âm thanh cuộc họp online, nhận dạng tiếng Nhật và tiếng Việt, dịch sang ngôn ngữ còn lại rồi hiện phụ đề ngay. Nội dung được lưu vào PostgreSQL trên máy của bạn để xem lại, tóm tắt và hỏi đáp. Phần nhận dạng và dịch dùng Gemini hoặc Groq với API key của bạn.

> Ảnh trong tài liệu chụp từ ứng dụng thật với nội dung hội thoại minh họa.

## Mục lục

- [Tính năng](#tính-năng)
- [Bắt đầu nhanh](#bắt-đầu-nhanh)
- [Hướng dẫn sử dụng](#hướng-dẫn-sử-dụng)
- [Cách hoạt động](#cách-hoạt-động)
- [Cấu hình](#cấu-hình)
- [API](#api)
- [Phát triển](#phát-triển)
- [Kiểm thử](#kiểm-thử)
- [Quyền riêng tư và giới hạn](#quyền-riêng-tư-và-giới-hạn)
- [Xử lý sự cố](#xử-lý-sự-cố)

## Tính năng

| Tính năng | Mô tả | Trình duyệt | Desktop |
|---|---|:---:|:---:|
| Phụ đề song ngữ | Tự nhận ra tiếng Nhật hay tiếng Việt và dịch hai chiều | ✓ | ✓ |
| Tóm tắt | Nội dung chính, việc cần làm và tên cuộc họp | ✓ | ✓ |
| Lịch sử | Xem lại, sao chép, tải TXT hoặc Markdown, in ra PDF | ✓ | ✓ |
| Hỏi đáp về cuộc họp | Câu trả lời kèm câu gốc làm căn cứ | ✓ | ✓ |
| Gợi ý câu trả lời | Gõ ý tiếng Việt, nhận câu tiếng Nhật kèm romaji | ✓ | ✓ |
| Từ điển thuật ngữ | Giữ cách dịch tên riêng và từ chuyên ngành thống nhất | ✓ | ✓ |
| Đánh dấu câu quan trọng | `Ctrl+Alt+M` hoặc nút ☆ | ✓ | ✓ |
| Dịch cuộc họp online | Dịch cả tiếng người bên kia trong Teams, Zoom… | | ✓ |
| Phụ đề nổi | Cửa sổ trong suốt luôn nằm trên ứng dụng khác | | ✓ |
| Khởi động một lần | Mở app là database và backend tự chạy | | ✓ |

## Bắt đầu nhanh

Bạn cần một API key của [Gemini](https://aistudio.google.com/apikey) hoặc [Groq](https://console.groq.com/keys). Chọn một trong hai cách chạy.

### Cách 1: ứng dụng desktop (Windows)

Bộ cài kèm sẵn backend và Java, nên máy dùng chỉ cần thêm [Docker Desktop](https://www.docker.com/products/docker-desktop/) để chạy database. Repo không chứa bộ cài; xem [Tạo bộ cài](#tạo-bộ-cài-desktop) để tự tạo.

1. Cài Docker Desktop, rồi chạy `LinguaLive_0.1.0_x64-setup.exe`.
2. Mở LinguaLive, vào **Cài đặt**, chọn Gemini hoặc Groq và dán API key.
3. Chờ database và backend khởi động. Lần đầu cần mạng để tải PostgreSQL và có thể mất vài phút.
4. Bấm **Bắt đầu phiên**.

### Cách 2: chạy từ mã nguồn trên trình duyệt

Cần JDK 25, Node.js 20 trở lên, Docker Desktop (hoặc PostgreSQL 16 có sẵn) và Chrome hoặc Edge.

Terminal 1, chạy từ thư mục gốc của repo:

```powershell
docker compose up -d

$env:JAVA_HOME = 'C:\path\to\jdk-25'
$env:GEMINI_API_KEY = 'your-key'
cd backend
.\mvnw.cmd spring-boot:run
```

Terminal 2:

```powershell
cd frontend
npm ci
npm run dev
```

Mở <http://localhost:5173>, cho phép dùng micro rồi bấm **Bắt đầu phiên**. Flyway tự tạo bảng khi backend khởi động. Trên Linux/macOS dùng `./mvnw` thay cho `.\mvnw.cmd`.

Muốn dùng Groq, thay `GEMINI_API_KEY` bằng:

```powershell
$env:GROQ_ENABLED = 'true'
$env:GROQ_API_KEY = 'your-key'
```

## Hướng dẫn sử dụng

### Phiên dịch một cuộc họp

1. Chọn micro. Trên desktop, chọn thêm **Âm thanh cuộc họp** nếu họp online.
2. Bấm **Bắt đầu phiên** và nói tự nhiên. Phụ đề hiện sau khi người nói ngừng một lúc ngắn.
3. **Tạm dừng** ngừng thu âm; **Tóm tắt ngay** tạo bản tóm tắt từ đầu cuộc họp.
4. **Kết thúc** lưu các câu còn lại và đưa cuộc họp vào lịch sử.

Tóm tắt cần ít nhất 3 câu. Ứng dụng cũng tự tóm tắt sau 30 giây im lặng; từ lần thứ hai, tóm tắt tự động cần thêm ít nhất 10 câu mới.

### Phụ đề nổi và cuộc họp online

<img src="assets/readme/overlay.png" width="820" alt="Cửa sổ phụ đề trong suốt nằm trên một cuộc họp trực tuyến minh họa">

Kéo cửa sổ phụ đề để di chuyển, kéo cạnh để đổi cỡ. Rê chuột vào để chỉnh cỡ chữ, độ đậm của nền và ẩn/hiện câu gốc.

| Phím tắt | Tác dụng |
|---|---|
| `Ctrl+Alt+S` | Ẩn hoặc hiện phụ đề nổi (desktop) |
| `Ctrl+Alt+L` | Khóa để chuột bấm xuyên qua, bấm lại để mở khóa (desktop) |
| `Ctrl+Alt+M` | Đánh dấu câu mới nhất. Desktop dùng được từ mọi cửa sổ; trình duyệt cần đang ở trang này |

Mục **Âm thanh cuộc họp** chọn loa hoặc tai nghe đang phát tiếng người bên kia. Mục này mặc định tắt và phải bật lại mỗi lần mở ứng dụng. Khi bật, phụ đề, lịch sử, file xuất và tóm tắt ghi nhãn **Bạn** (micro) hoặc **Người khác** (âm thanh máy phát); nhiều người ở phía bên kia dùng chung một nhãn.

- Ứng dụng phải chạy trên chính máy đang mở cuộc họp. Nếu cuộc họp ở máy của bạn mà ứng dụng chạy qua Remote Desktop thì không thu được.
- Mọi âm thanh phát qua thiết bị đó đều được dịch và gửi tới dịch vụ AI, kể cả nhạc và thông báo. Hãy báo trước cho người tham gia.
- Nên đeo tai nghe, vì micro có thể thu lại tiếng loa và tạo câu trùng.
- Hai phía được gửi riêng nên số lượt gọi AI có thể tăng gần gấp đôi.
- Không thu được nội dung có bảo vệ bản quyền, hoặc khi chương trình khác chiếm riêng thiết bị phát.

### Gợi ý câu trả lời

<img src="assets/readme/reply.png" width="720" alt="Ba câu trả lời tiếng Nhật từ trang trọng đến thông thường, kèm romaji và nút sao chép">

Gõ ý muốn nói bằng tiếng Việt để nhận vài câu tiếng Nhật, từ trang trọng đến thông thường. Trong khi họp, 10 câu gần nhất được gửi kèm làm ngữ cảnh. AI có thể diễn đạt sai ý, nên kiểm tra lại các câu quan trọng trước khi nói.

### Lịch sử và hỏi đáp

<img src="assets/readme/history.png" width="820" alt="Chi tiết cuộc họp với câu hỏi, câu trả lời và hai câu gốc làm căn cứ">

Mở một cuộc họp đã kết thúc để đọc lại, xuất file hoặc đặt câu hỏi. Mỗi câu hỏi độc lập với câu trước, gửi kèm tối đa 1000 câu cuối của cuộc họp và không được lưu lại.

Câu đã đánh dấu có ★ trong phụ đề, lịch sử và file xuất, được ưu tiên khi tóm tắt và lọc riêng được. Chỉ đánh dấu hoặc bỏ dấu được trong khi phiên còn chạy.

### Từ điển thuật ngữ

<img src="assets/readme/glossary.png" width="820" alt="Từ điển với các cặp thuật ngữ tiếng Nhật và tiếng Việt">

Lưu tối đa 100 cặp Nhật ↔ Việt, dùng cho cả hai chiều. Thay đổi có hiệu lực từ câu tiếp theo; cuộc họp đã lưu không đổi. Muốn sửa một cặp thì xóa rồi thêm lại.

- Từ điển giúp AI dịch thống nhất hơn nhưng không bảo đảm đúng mọi lần.
- Khi dùng Groq, bước nhận dạng giọng nói không dùng từ điển, vì gợi ý cho Whisper nên cùng ngôn ngữ với câu nói mà ứng dụng chưa biết trước.

### Cài đặt

<img src="assets/readme/settings.png" width="820" alt="Màn hình cài đặt dịch vụ AI, API key, địa chỉ backend và thời gian chờ">

- **Dịch vụ AI và API key** (chỉ trên desktop): key được giữ trong Windows Credential Manager và chỉ dùng cho backend do ứng dụng khởi động.
- **Địa chỉ backend**: chỉ đổi được khi không có phiên đang chạy; bấm **Về mặc định** để quay lại địa chỉ ban đầu.
- **Chờ im lặng trước khi gửi**: ngắn hơn thì phụ đề ra nhanh hơn nhưng tốn nhiều lượt gọi AI và câu dễ bị cắt rời.

## Cách hoạt động

### Kiến trúc

```mermaid
flowchart LR
    subgraph client["Trình duyệt hoặc ứng dụng desktop"]
        audio["Micro và<br/>âm thanh cuộc họp"] --> vad["Phát hiện giọng nói<br/>và gộp câu"]
        ui["Phụ đề, lịch sử,<br/>cài đặt"]
        overlay["Phụ đề nổi<br/>(desktop)"]
        ui --> overlay
    end
    subgraph server["Backend Spring Boot"]
        ws["WebSocket<br/>/ws/audio"] --> pipeline["Nhận dạng → Dịch → Lưu tạm"]
        pipeline --> summary["Tóm tắt và đặt tên"]
        rest["REST /api"]
    end
    ai["Gemini hoặc Groq"]
    db[("PostgreSQL")]
    vad -->|"âm thanh PCM"| ws
    ws -->|"phụ đề, tóm tắt"| ui
    ui <--> rest
    pipeline <--> ai
    summary <--> ai
    rest <--> ai
    pipeline --> db
    summary --> db
    rest <--> db
```

Bản desktop dùng chung giao diện web, chạy trong Tauri và thêm phần thu âm thanh máy, phụ đề nổi, phím tắt toàn cục và việc khởi động backend.

### Luồng của một câu nói

```mermaid
sequenceDiagram
    actor U as Người nói
    participant C as Giao diện
    participant B as Backend
    participant A as Gemini / Groq
    participant D as PostgreSQL
    U->>C: Nói một câu
    C->>C: Phát hiện giọng nói, chờ khoảng lặng
    C->>B: AUDIO_CHUNK
    B-->>C: CHUNK_RECEIVED
    B->>A: Nhận dạng giọng nói
    A-->>B: Câu gốc và ngôn ngữ
    B->>A: Dịch, kèm 5 câu gần nhất và thuật ngữ
    A-->>B: Bản dịch
    B-->>C: TRANSLATION
    C-->>U: Hiện phụ đề
    B->>D: Ghi theo lô 10 câu
    opt Bấm tóm tắt hoặc im lặng 30 giây
        B->>A: Tóm tắt cuộc họp
        B->>D: Lưu tóm tắt và tên cuộc họp
        B-->>C: SUMMARY và TITLE
    end
    U->>C: Kết thúc
    C->>B: CLOSE_SESSION
    B->>D: Ghi các câu còn lại
    B-->>C: SESSION_CLOSED
```

Các câu trong một phiên được xử lý lần lượt. Nếu bước dịch thất bại, câu gốc vẫn được giữ.

### Luồng khởi động của ứng dụng desktop

```mermaid
flowchart TD
    open["Mở ứng dụng"] --> alive{"Backend đã trả lời ở<br/>địa chỉ trong Cài đặt?"}
    alive -->|Có| ready["Sẵn sàng"]
    alive -->|Không| local{"Địa chỉ ở máy này?"}
    local -->|Không| remote["Báo không kết nối được"]
    local -->|Có| key{"Có API key?"}
    key -->|Không| ask["Nhắc nhập key<br/>trong Cài đặt"]
    key -->|Có| pg{"Có DB_URL hoặc<br/>cổng 5432 đang chạy?"}
    pg -->|Không| docker["Bật Docker Desktop<br/>và PostgreSQL"] --> java
    pg -->|Có| java["Chạy backend kèm theo"]
    java --> ready
    ready -->|Đóng ứng dụng| save["Backend do ứng dụng chạy<br/>lưu cuộc họp rồi tự dừng"]
```

Database vẫn chạy trong Docker sau khi đóng ứng dụng. Backend do bạn tự chạy không bị ứng dụng tắt.

### Dữ liệu

```mermaid
erDiagram
    meetings ||--o{ messages : "có"
    meetings ||--o{ summaries : "có"
    meetings {
        uuid id PK
        varchar session_id UK
        varchar title
        timestamptz started_at
        timestamptz ended_at
        int total_messages
        boolean transcript_expired
    }
    messages {
        uuid id PK
        uuid meeting_id FK
        bigint sequence_number
        text original_text
        text translated_text
        varchar speaker
        boolean important
    }
    summaries {
        uuid id PK
        uuid meeting_id FK
        varchar trigger_type
        text content
        jsonb action_items
    }
    glossary_terms {
        uuid id PK
        varchar japanese UK
        varchar vietnamese
    }
```

Schema do Flyway quản lý trong `backend/src/main/resources/db/migration`.

## Cấu hình

### Biến môi trường của backend

Các biến này được đọc khi backend khởi động.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `GEMINI_API_KEY` | | Bắt buộc khi dùng Gemini |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Model cho mọi bước khi dùng Gemini |
| `GROQ_ENABLED` | `false` | Đặt `true` để dùng Groq thay Gemini |
| `GROQ_API_KEY` | | Bắt buộc khi dùng Groq |
| `GROQ_STT_MODEL` | `whisper-large-v3-turbo` | Model nhận dạng giọng nói |
| `GROQ_TRANSLATION_MODEL` | `openai/gpt-oss-20b` | Model dịch |
| `GROQ_SUMMARY_MODEL` | `openai/gpt-oss-120b` | Model tóm tắt, gợi ý và hỏi đáp |
| `DB_URL` | `jdbc:postgresql://localhost:5432/realtime_translator` | Địa chỉ PostgreSQL |
| `DB_USERNAME`, `DB_PASSWORD` | `postgres`, `postgres` | Tài khoản PostgreSQL |
| `SERVER_ADDRESS`, `SERVER_PORT` | `127.0.0.1`, `8080` | Nơi backend lắng nghe |
| `APP_RETENTION_ENABLED` | `false` | Xóa transcript cũ hơn 90 ngày, chạy lúc 03:00 mỗi ngày và giữ lại tóm tắt |

Ngưỡng im lặng, kích thước bộ đệm, giới hạn âm thanh và `app.websocket.allowed-origins` nằm trong [`application.yaml`](backend/src/main/resources/application.yaml).

### Biến môi trường của frontend

Chép [`frontend/.env.example`](frontend/.env.example) thành `frontend/.env.local`, sửa rồi chạy lại `npm run dev`.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `VITE_WS_URL` | `ws://localhost:8080/ws/audio` | Địa chỉ WebSocket của backend |
| `VITE_BATCH_PAUSE_MS` | `1500` | Im lặng bao lâu thì gửi; `0` là gửi ngay từng câu. Giá trị trong mục Cài đặt được ưu tiên hơn |
| `VITE_BATCH_MAX_SECONDS` | `20` | Độ dài tối đa của một lượt gửi, từ 3 đến 28 giây |

### Tiết kiệm lượt gọi với Groq miễn phí

Gói miễn phí giới hạn cả số lượt gọi lẫn thời lượng âm thanh; xem mức của tài khoản tại [trang hạn mức của Groq](https://console.groq.com/settings/limits). Frontend đã gộp các câu nói sát nhau thành một lượt gửi. Tăng khoảng chờ thì tốn ít lượt hơn. Nếu hai người đổi lượt nhanh hơn khoảng chờ, tiếng Nhật và tiếng Việt có thể vào chung một lượt và bị nhận dạng sai; khi đó hãy giảm khoảng chờ.

Khi dịch vụ trả HTTP 429, backend chờ đúng thời gian được yêu cầu (tối đa 30 giây) rồi thử lại. Nếu phải chờ lâu hơn thì báo lỗi ngay.

## API

### REST

| Phương thức | Đường dẫn | Tác dụng |
|---|---|---|
| `GET` | `/api/sessions?page=0&size=20` | Danh sách cuộc họp đã kết thúc |
| `GET` | `/api/sessions/{sessionId}` | Thông tin một cuộc họp |
| `GET` | `/api/sessions/{sessionId}/transcript` | Các câu gốc và bản dịch |
| `GET` | `/api/sessions/{sessionId}/summaries` | Các bản tóm tắt |
| `POST` | `/api/sessions/{sessionId}/questions` | Hỏi về cuộc họp: `{"question": "…"}` |
| `POST` | `/api/replies` | Gợi ý câu tiếng Nhật: `{"sessionId": null, "text": "…"}` |
| `GET`, `POST` | `/api/glossary` | Xem hoặc thêm thuật ngữ: `{"japanese": "…", "vietnamese": "…"}` |
| `DELETE` | `/api/glossary/{id}` | Xóa thuật ngữ |

### WebSocket `/ws/audio`

| Chiều | Loại message |
|---|---|
| Client → backend | `AUDIO_CHUNK`, `MANUAL_SUMMARY`, `MARK_IMPORTANT`, `CLOSE_SESSION` |
| Backend → client | `CHUNK_RECEIVED`, `TRANSLATION`, `SUMMARY`, `SUMMARY_SKIPPED`, `TITLE`, `SESSION_CLOSED`, `ERROR` |

Âm thanh là PCM mono 16 kHz, signed 16 bit little endian, mã hóa base64 trong JSON. Session ID dài 8–64 ký tự gồm chữ, số, `_` hoặc `-`; `sequenceNumber` tăng dần trong mỗi kết nối. Cấu trúc đầy đủ nằm trong [`contract.ts`](frontend/src/contract.ts).

## Phát triển

### Cấu trúc thư mục

```text
backend/                       Spring Boot
  src/main/java/app/realtimetranslator/
    inbound/                   Nhận WebSocket và kiểm tra dữ liệu
    pipeline/                  Nhận dạng, dịch, lưu tạm theo thứ tự
    outbound/                  Gọi Gemini/Groq, gửi kết quả về client
    session/                   Vòng đời phiên và ghi database
    silence/, summary/         Phát hiện im lặng, tóm tắt, đặt tên
    glossary/, history/, reply/  Từ điển, lịch sử và hỏi đáp, gợi ý câu
  src/main/resources/db/migration/  Schema Flyway
frontend/
  src/components/, src/hooks/  Giao diện và luồng âm thanh
  src/desktop/                 Phần chỉ có trên desktop
  src-tauri/                   Vỏ desktop viết bằng Rust
  e2e/                         Kiểm thử Playwright
compose.yaml                   PostgreSQL cho máy local
```

### Tạo bộ cài desktop

Ngoài các yêu cầu ở trên, cần:

- Rust 1.92 trở lên ([rustup](https://rustup.rs), toolchain MSVC).
- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) với mục "Desktop development with C++".
- WebView2, thường có sẵn trên Windows 10/11.

```powershell
$env:JAVA_HOME = 'C:\path\to\jdk-25'
cd frontend
npm ci
npm run desktop:build
```

Bộ cài nằm trong `frontend\src-tauri\target\release\bundle\nsis`. Lần biên dịch đầu mất vài phút.

Khi phát triển, dùng `npm run desktop`. Lệnh này không kèm backend, nên hãy tự chạy PostgreSQL và backend, đồng thời tắt `npm run dev` vì cả hai dùng cổng 5173.

## Kiểm thử

```powershell
cd backend
.\mvnw.cmd verify

cd ..\frontend
npm ci
npm test
npm run lint
npm run build
npx playwright install chromium
npm run e2e
```

Test dùng dịch vụ AI giả nên không tốn lượt gọi trả phí. Test database cần Docker hoặc một database riêng qua `TEST_DATABASE_URL`, `TEST_DATABASE_USERNAME` và `TEST_DATABASE_PASSWORD`; nếu không có cả hai thì các bài này được bỏ qua. **Chỉ trỏ tới database dành riêng cho test, vì test tạo và xóa dữ liệu.**

<details>
<summary><b>E2E với backend thật</b></summary>

Chạy server thử với dịch vụ AI giả. Server dùng cổng 8081 cho WebSocket và 8082 để kiểm tra dữ liệu đã lưu:

```powershell
$env:JAVA_HOME = 'C:\path\to\jdk-25'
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

</details>

<details>
<summary><b>Kiểm tra mất database giữa phiên</b></summary>

`backend/scripts/verify-db-outage-recovery.ps1` tắt rồi bật lại PostgreSQL bằng `pg_ctl` để kiểm tra không mất hoặc trùng câu. Chỉ dùng với một cụm PostgreSQL tạm nằm dưới thư mục temp, không dùng với database chứa dữ liệu cần giữ. Khi server thử đang chạy với cụm đó, chạy từ `backend`:

```powershell
.\scripts\verify-db-outage-recovery.ps1 -PostgresRoot "$env:TEMP\my-isolated-pg16"
```

</details>

Xem thêm [`frontend/README.md`](frontend/README.md).

## Quyền riêng tư và giới hạn

- Âm thanh, câu thoại và thuật ngữ liên quan được gửi tới Gemini hoặc Groq. Không nhập thông tin mật vào từ điển.
- Transcript và tóm tắt nằm trong PostgreSQL trên máy của bạn. Log không ghi nội dung hội thoại theo mặc định; profile `local` ghi cả tham số SQL nên chỉ dùng với dữ liệu thử.
- Ứng dụng chưa có đăng nhập và backend mặc định chỉ nhận kết nối từ chính máy đó. Nếu triển khai ra ngoài, hãy dùng HTTPS/WSS, tự thêm lớp xác thực và đặt `app.websocket.allowed-origins` cho đúng.
- Chỉ chạy một backend trên mỗi database, vì lúc khởi động backend đóng mọi cuộc họp còn mở.
- Mất kết nối sẽ kết thúc cuộc họp hiện tại; khi kết nối lại, một cuộc họp mới bắt đầu.
- Tắt backend bình thường sẽ lưu mọi cuộc họp đang mở. Nếu backend bị crash, có thể mất các câu chưa ghi, thường dưới 10 câu.
- Chưa có đọc bản dịch thành tiếng và chưa nhận ra từng người nói.

## Xử lý sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| Micro không hoạt động | Cho phép dùng micro trong trình duyệt, hoặc trong Windows Settings > Privacy & security > Microphone |
| Báo chưa có API key | Mở **Cài đặt**, chọn dịch vụ AI và dán key; hoặc đặt biến môi trường của Windows rồi mở lại ứng dụng |
| Báo không tìm thấy hoặc không bật được Docker | Cài hoặc mở Docker Desktop rồi bấm **Thử lại** |
| Cổng của backend đang bị dùng | Đổi địa chỉ trong **Cài đặt**, ví dụ `localhost:8090` |
| Backend dừng khi khởi động | Xem `%LOCALAPPDATA%\app.lingualive.desktop\backend.log`; file được ghi mới mỗi lần khởi động |
| Báo vượt hạn mức | Chờ một lúc, hoặc tăng khoảng chờ trong **Cài đặt** |
| Lịch sử cũ không hiện trong bản desktop | Ứng dụng dùng chung dữ liệu với `docker compose up -d` chạy từ thư mục tên `realtime-translating`. Nếu trước đây chạy từ thư mục tên khác, hãy bật database cũ trước khi mở ứng dụng |
| Muốn dùng PostgreSQL riêng với bản desktop | Đặt `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` trong biến môi trường của Windows; ứng dụng sẽ không đụng tới Docker |
