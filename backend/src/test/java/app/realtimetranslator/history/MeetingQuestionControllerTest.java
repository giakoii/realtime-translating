package app.realtimetranslator.history;

import app.realtimetranslator.config.AppProperties;
import app.realtimetranslator.outbound.GptClient;
import app.realtimetranslator.session.entity.MessageEntity;
import app.realtimetranslator.session.repository.MessageRepository;
import app.realtimetranslator.summary.SummaryPromptBuilder;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.List;
import java.util.stream.LongStream;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class MeetingQuestionControllerTest {
    private final GptClient client = mock(GptClient.class);
    private final MessageRepository messages = mock(MessageRepository.class);
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        AppProperties properties = mock(AppProperties.class);
        when(properties.summary()).thenReturn(new AppProperties.Summary("model", .5, 2000, 30, 1, 3, 50, 200, 3, 10));
        mvc = MockMvcBuilders.standaloneSetup(new MeetingQuestionController(messages, new MeetingQuestions(
                client, new SummaryPromptBuilder(), JsonMapper.builder().build(), properties))).build();
    }

    @Test
    void answersFromTheTranscriptAndDropsSourcesThatDoNotExist() throws Exception {
        saved(3);
        when(client.answer(anyString(), anyString())).thenReturn("{\"answer\":\"Thứ Sáu\",\"sources\":[2,99,1,2,null]}");

        ask("Hạn chốt?").andExpect(status().isOk())
                .andExpect(content().json("{\"answer\":\"Thứ Sáu\",\"sources\":[1,2],\"truncated\":false}"));

        var input = ArgumentCaptor.forClass(String.class);
        verify(client).answer(anyString(), input.capture());
        assertTrue(input.getValue().contains("[0] Người khác, ja: 原文0"));
        assertTrue(input.getValue().endsWith("Câu hỏi: Hạn chốt?"));
    }

    @Test
    void readsOnlyTheLastPartOfAVeryLongMeetingAndSaysSo() throws Exception {
        saved(5);
        when(client.answer(anyString(), anyString())).thenReturn("{\"answer\":\"Không có\",\"sources\":[0,4]}");

        ask("Hạn chốt?").andExpect(jsonPath("$.truncated").value(true)).andExpect(jsonPath("$.sources[0]").value(4));

        var input = ArgumentCaptor.forClass(String.class);
        verify(client).answer(anyString(), input.capture());
        assertFalse(input.getValue().contains("原文1"));
        assertTrue(input.getValue().contains("原文2"));
    }

    @Test
    void refusesInvalidQuestionsAndMeetingsWithoutATranscript() throws Exception {
        when(messages.findBySessionIdOrderBySequenceNumberAsc("meeting")).thenReturn(List.of());
        ask("Hạn chốt?").andExpect(status().isNotFound());
        saved(1);
        ask(" ").andExpect(status().isBadRequest());
        ask("a".repeat(501)).andExpect(status().isBadRequest());
        verifyNoInteractions(client);
    }

    @Test
    void reportsUnusableAnswers() throws Exception {
        saved(1);
        for (String unusable : List.of("not json", "null", "{\"sources\":[0]}")) {
            when(client.answer(anyString(), anyString())).thenReturn(unusable);
            ask("Hạn chốt?").andExpect(status().isBadGateway());
        }
    }

    private void saved(int count) {
        when(messages.findBySessionIdOrderBySequenceNumberAsc("meeting"))
                .thenReturn(LongStream.range(0, count).mapToObj(MeetingQuestionControllerTest::message).toList());
    }

    private static MessageEntity message(long sequence) {
        var message = new MessageEntity();
        message.setSessionId("meeting");
        message.setSequenceNumber(sequence);
        message.setOriginalText("原文" + sequence);
        message.setTranslatedText("câu " + sequence);
        message.setSourceLang("ja");
        message.setTargetLang("vi");
        message.setSpokenAt(Instant.EPOCH);
        message.setSpeaker("others");
        return message;
    }

    private ResultActions ask(String question) throws Exception {
        return mvc.perform(post("/api/sessions/meeting/questions").contentType(MediaType.APPLICATION_JSON)
                .content("{\"question\":\"" + question + "\"}"));
    }
}
