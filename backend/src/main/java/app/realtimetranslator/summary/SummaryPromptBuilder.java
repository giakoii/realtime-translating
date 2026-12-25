package app.realtimetranslator.summary;

import app.realtimetranslator.session.ScriptEntry;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
public class SummaryPromptBuilder {

    public String systemPrompt(List<String> glossary) {
        String prompt = """
                Bạn là trợ lý tóm tắt cuộc họp song ngữ Nhật-Việt. Hãy viết bản tóm tắt ngắn gọn, chính xác bằng tiếng Việt.
                Chỉ sử dụng thông tin có trong hội thoại, không suy đoán. Giữ nguyên tên riêng và thuật ngữ kỹ thuật.
                Khi có nhãn, "Người dùng" là người đang dùng ứng dụng, "Người khác" là một hoặc nhiều người ở đầu bên kia cuộc họp, không phải tên riêng.
                Câu có dấu ★ được người dùng đánh dấu là quan trọng; bản tóm tắt phải nêu nội dung của các câu đó.
                Trả về đúng một JSON object với cấu trúc:
                {"content":"Nội dung tóm tắt dạng Markdown","actionItems":[{"who":"Người phụ trách","what":"Việc cần làm","deadline":null}]}
                Nếu không có việc cần làm, actionItems là mảng rỗng.
                """.strip();
        return glossary.isEmpty() ? prompt : prompt
                + "\nLuôn dùng cách dịch sau cho tên riêng và thuật ngữ (tiếng Nhật = tiếng Việt):\n"
                + String.join("\n", glossary);
    }

    public String transcript(List<ScriptEntry> entries) {
        StringBuilder transcript = new StringBuilder();
        for (ScriptEntry entry : entries) {
            transcript.append('[').append(entry.sequenceNumber()).append("] ")
                    .append(entry.important() ? "★ " : "")
                    .append(speakerLabel(entry.speaker()))
                    .append(entry.sourceLang()).append(": ")
                    .append(entry.originalText()).append('\n');
            if (entry.translatedText() != null && !entry.translatedText().isBlank()) {
                transcript.append("  ").append(entry.targetLang()).append(": ")
                        .append(entry.translatedText()).append('\n');
            }
        }
        return transcript.toString();
    }

    private static String speakerLabel(String speaker) {
        if (speaker == null) {
            return "";
        }
        return "me".equals(speaker) ? "Người dùng, " : "Người khác, ";
    }
}
