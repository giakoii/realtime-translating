package app.realtimetranslator.summary;

import app.realtimetranslator.session.ScriptEntry;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class SummaryPromptBuilderTest {

    @Test
    void buildsVietnameseJsonInstructionsAndBilingualTranscript() {
        SummaryPromptBuilder builder = new SummaryPromptBuilder();
        ScriptEntry entry = entry(7);

        String prompt = builder.systemPrompt(List.of());
        String transcript = builder.transcript(List.of(entry));

        assertTrue(prompt.contains("tiếng Việt"));
        assertTrue(prompt.contains("actionItems"));
        assertEquals(prompt + "\nLuôn dùng cách dịch sau cho tên riêng và thuật ngữ (tiếng Nhật = tiếng Việt):\n田中 = Tanaka",
                builder.systemPrompt(List.of("田中 = Tanaka")));
        assertTrue(transcript.contains("[7] ja: original-7"));
        assertTrue(transcript.contains("vi: translated-7"));
    }

    @Test
    void namesTheSideThatSpokeWhenItIsKnown() {
        String transcript = new SummaryPromptBuilder().transcript(List.of(
                ScriptEntry.create("s", "はい", "Vâng", "ja", "vi", Instant.EPOCH, 1, "others"),
                ScriptEntry.create("s", "Chào", "こんにちは", "vi", "ja", Instant.EPOCH, 2, "me")));

        assertTrue(transcript.contains("[1] Người khác, ja: はい"));
        assertTrue(transcript.contains("[2] Người dùng, vi: Chào"));
    }

    @Test
    void starsTheSentencesTheUserMarked() {
        var marked = new ScriptEntry("id", "s", "金曜日です", "Thứ Sáu", "ja", "vi", Instant.EPOCH, 3, "others", true);

        assertTrue(new SummaryPromptBuilder().transcript(List.of(marked)).startsWith("[3] ★ Người khác, ja: 金曜日です"));
        assertTrue(new SummaryPromptBuilder().systemPrompt(List.of()).contains("★"));
    }

    static ScriptEntry entry(long sequence) {
        return new ScriptEntry("id-" + sequence, "session01", "original-" + sequence,
                "translated-" + sequence, "ja", "vi", Instant.EPOCH, sequence, null, false);
    }
}
