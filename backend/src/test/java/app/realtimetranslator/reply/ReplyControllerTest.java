package app.realtimetranslator.reply;

import app.realtimetranslator.glossary.Glossary;
import app.realtimetranslator.outbound.GptClient;
import app.realtimetranslator.session.ScriptEntry;
import app.realtimetranslator.session.SessionRepository;
import app.realtimetranslator.summary.SummaryPromptBuilder;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ReplyControllerTest {
    private final GptClient client = mock(GptClient.class);
    private final Glossary glossary = mock(Glossary.class);
    private final SessionRepository sessions = new SessionRepository();
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new ReplyController(new ReplySuggester(
            client, sessions, new SummaryPromptBuilder(), glossary, JsonMapper.builder().build()))).build();

    @Test
    void suggestsRepliesUsingTheGlossaryAndOnlyTheLatestSentences() throws Exception {
        var buffer = sessions.getOrCreate("session_01");
        for (int sequence = 0; sequence < 12; sequence++) {
            buffer.add(ScriptEntry.create("session_01", "原文" + sequence, "câu", "ja", "vi", Instant.EPOCH, sequence, "others"));
        }
        when(glossary.linesFor("Tôi sẽ hỏi Tanaka")).thenReturn(List.of("田中 = Tanaka"));
        when(client.answer(anyString(), eq("Tôi sẽ hỏi Tanaka"))).thenReturn("""
                {"replies":[{"japanese":"田中に確認いたします。","reading":"Tanaka ni kakunin itashimasu.","note":"Với khách"},
                {"japanese":" ","reading":"","note":""}]}""");

        request("{\"sessionId\":\"session_01\",\"text\":\" Tôi sẽ hỏi Tanaka \"}").andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].reading").value("Tanaka ni kakunin itashimasu."));

        var prompt = ArgumentCaptor.forClass(String.class);
        verify(client).answer(prompt.capture(), anyString());
        assertTrue(prompt.getValue().contains("田中 = Tanaka"));
        assertTrue(prompt.getValue().contains("原文2\n") && prompt.getValue().contains("原文11\n"));
        assertFalse(prompt.getValue().contains("原文1\n"));
    }

    @Test
    void worksWithoutASession() throws Exception {
        when(client.answer(anyString(), anyString())).thenReturn("{\"replies\":[{\"japanese\":\"はい\"}]}");
        request("{\"text\":\"Vâng\"}").andExpect(status().isOk());
        request("{\"sessionId\":\"unknown\",\"text\":\"Vâng\"}").andExpect(status().isOk());
    }

    @Test
    void reportsUnusableAnswersAndRefusesEmptyOrLongText() throws Exception {
        for (String unusable : List.of("not json", "{}", "{\"replies\":[]}", "null")) {
            when(client.answer(anyString(), anyString())).thenReturn(unusable);
            request("{\"text\":\"Vâng\"}").andExpect(status().isBadGateway());
        }
        var untouched = mock(ReplySuggester.class);
        var strict = MockMvcBuilders.standaloneSetup(new ReplyController(untouched)).build();
        for (String text : List.of(" ", "a".repeat(1_001))) {
            strict.perform(post("/api/replies").contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"" + text + "\"}"))
                    .andExpect(status().isBadRequest());
        }
        verifyNoInteractions(untouched);
    }

    private org.springframework.test.web.servlet.ResultActions request(String json) throws Exception {
        return mvc.perform(post("/api/replies").contentType(MediaType.APPLICATION_JSON).content(json));
    }
}
