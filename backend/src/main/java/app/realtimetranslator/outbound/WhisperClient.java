package app.realtimetranslator.outbound;

import java.time.Duration;
import java.util.Base64;
import java.util.List;

import app.realtimetranslator.config.AppProperties;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/**
 * Synchronous speech-to-text client. Sends PCM audio to Gemini and reads back the transcript
 * and its ISO 639-1 language code as JSON.
 */
@Component
public class WhisperClient {
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private static final String TRANSCRIPTION_PROMPT = """
            Transcribe the speech in this audio exactly as spoken, in its original language.
            The speaker is using Japanese ("ja") or Vietnamese ("vi").
            Identify the spoken language as an ISO 639-1 code ("ja" or "vi").
            Return only JSON: {"text": "<transcript>", "language": "<ISO 639-1 code>"}.
            If there is only noise or no clear speech, return {"text": "", "language": ""}.
            """;

    private final RestClient restClient;
    private final GroqClient groqClient;
    private final String model;
    private final int maxRetries;

    public WhisperClient(AppProperties properties) {
        var gemini = properties.gemini();
        var stt = gemini.stt();
        this.groqClient = properties.groq().enabled() ? new GroqClient(properties.groq(), Duration.ofSeconds(stt.timeoutSeconds()), stt.maxRetries()) : null;
        this.model = stt.model();
        this.maxRetries = stt.maxRetries();
        this.restClient = GeminiHttp.newClient(gemini.baseUrl(), gemini.apiKey(),
                Duration.ofSeconds(stt.timeoutSeconds()));
    }

    public WhisperResponse transcribe(byte[] pcmAudio, int sampleRate, List<String> glossary) {
        // Groq gets no glossary: Whisper's prompt should be in the spoken language, which is not known yet.
        if (groqClient != null) return groqClient.transcribe(pcmAudio, sampleRate);
        byte[] wavAudio = AudioConverter.addWavHeader(pcmAudio, sampleRate, 1, 16);
        var request = new GeminiContent.Request(
                null,
                List.of(new GeminiContent.Content("user", List.of(
                        new GeminiContent.Part(prompt(glossary), null),
                        GeminiContent.audio(Base64.getEncoder().encodeToString(wavAudio))))),
                new GeminiContent.GenerationConfig(0, 4096, "application/json"));
        return parse(GeminiContent.generate(restClient, model, request, maxRetries));
    }

    private static String prompt(List<String> glossary) {
        return glossary.isEmpty() ? TRANSCRIPTION_PROMPT : TRANSCRIPTION_PROMPT
                + "\nThe speaker may use these terms (Japanese = Vietnamese). Use their spelling only for words "
                + "that are actually spoken, and never add or translate them:\n" + String.join("\n", glossary);
    }

    private static WhisperResponse parse(String json) {
        try {
            var response = JSON.readValue(json, WhisperResponse.class);
            return new WhisperResponse(
                    response.text() == null ? "" : response.text(),
                    response.language() == null ? "" : response.language());
        } catch (JacksonException malformed) {
            throw new RestClientException("Gemini returned a malformed transcription payload", malformed);
        }
    }
}
