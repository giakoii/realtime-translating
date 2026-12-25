package app.realtimetranslator.reply;

import app.realtimetranslator.glossary.Glossary;
import app.realtimetranslator.outbound.GptClient;
import app.realtimetranslator.session.ScriptBuffer;
import app.realtimetranslator.session.ScriptEntry;
import app.realtimetranslator.session.SessionRepository;
import app.realtimetranslator.summary.SummaryPromptBuilder;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.util.List;

/** Turns what the user wants to say in Vietnamese into Japanese sentences they can read aloud. */
@Service
@RequiredArgsConstructor
public class ReplySuggester {
    private static final int CONTEXT_ENTRIES = 10;
    private static final String PROMPT = """
            Bạn giúp người Việt phát biểu trong cuộc họp với người Nhật.
            Người dùng viết ý muốn nói bằng tiếng Việt. Hãy viết 3 câu tiếng Nhật diễn đạt đúng ý đó để đọc thành tiếng, \
            xếp từ trang trọng (kính ngữ với khách hàng) đến thông thường (です/ます với đồng nghiệp).
            Không thêm thông tin, lời hứa hay con số mà người dùng không nêu.
            Trả về đúng một JSON object với cấu trúc:
            {"replies":[{"japanese":"câu tiếng Nhật","reading":"cách đọc bằng romaji","note":"khi nào dùng, bằng tiếng Việt, tối đa 15 từ"}]}
            """.strip();

    private final GptClient client;
    private final SessionRepository sessions;
    private final SummaryPromptBuilder prompts;
    private final Glossary glossary;
    private final ObjectMapper mapper;

    /** The latest sentences of a running session help the model pick the right words. */
    public List<Reply> suggest(String sessionId, String text) {
        var system = new StringBuilder(PROMPT);
        var terms = glossary.linesFor(text);
        if (!terms.isEmpty()) {
            system.append("\n\nLuôn dùng cách dịch sau (tiếng Nhật = tiếng Việt):\n").append(String.join("\n", terms));
        }
        String context = prompts.transcript(recent(sessionId));
        if (!context.isEmpty()) {
            system.append("\n\nCác câu gần nhất trong cuộc họp, chỉ để hiểu ngữ cảnh:\n").append(context);
        }
        var answer = mapper.readValue(client.answer(system.toString(), text), Answer.class);
        var replies = answer == null || answer.replies() == null ? List.<Reply>of() : answer.replies().stream()
                .filter(reply -> reply != null && reply.japanese() != null && !reply.japanese().isBlank()).toList();
        if (replies.isEmpty()) {
            throw new IllegalStateException("The provider returned no reply");
        }
        return replies;
    }

    private List<ScriptEntry> recent(String sessionId) {
        var entries = sessionId == null ? List.<ScriptEntry>of()
                : sessions.get(sessionId).map(ScriptBuffer::getAll).orElse(List.of());
        return entries.subList(Math.max(0, entries.size() - CONTEXT_ENTRIES), entries.size());
    }

    public record Reply(String japanese, String reading, String note) {}
    private record Answer(List<Reply> replies) {}
}
