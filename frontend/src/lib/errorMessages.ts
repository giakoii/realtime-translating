import type { ServerFrame } from '../contract'

const MESSAGES: Record<string, string> = {
  RATE_LIMITED: 'Đã vượt hạn mức của dịch vụ nhận dạng giọng nói. Hãy chờ một lúc rồi nói lại.',
  PROVIDER_REJECTED: 'Dịch vụ nhận dạng giọng nói từ chối yêu cầu. Hãy kiểm tra API key và tên model ở máy chủ.',
  STT_FAILED: 'Không nhận dạng được câu vừa rồi. Hãy nói lại.',
  UNSUPPORTED_LANGUAGE: 'Đã bỏ qua một câu vì không nhận ra là tiếng Nhật hay tiếng Việt.',
  BACKPRESSURE: 'Máy chủ đang xử lý không kịp, câu vừa rồi đã bị bỏ qua.',
  INTERNAL: 'Máy chủ gặp lỗi khi xử lý câu vừa rồi.',
  SUMMARY_FAILED: 'Không tạo được tóm tắt. Hãy thử lại.',
  MARK_FAILED: 'Không đánh dấu được câu này. Hãy thử lại.',
  SESSION_BUSY: 'Phiên này đang được dùng ở kết nối khác.',
  SESSION_ENDED: 'Phiên này đã kết thúc.',
}

/** Text for the user; codes without a translation keep the server's own message. */
export function errorMessage(frame: Extract<ServerFrame, { type: 'ERROR' }>): string {
  return MESSAGES[frame.code] ?? frame.message
}
