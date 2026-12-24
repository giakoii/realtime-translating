package app.realtimetranslator.outbound;

import app.realtimetranslator.config.AppProperties;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Groq transcription and chat requests using the OpenAI-compatible API. */
public class GroqClient {
    private final RestClient client;
    private final AppProperties.Groq properties;
    private final int maxRetries;

    public GroqClient(AppProperties.Groq properties, Duration timeout, int maxRetries) {
        this.properties = properties;
        this.maxRetries = maxRetries;
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(timeout);
        factory.setReadTimeout(timeout);
        this.client = RestClient.builder().baseUrl(properties.baseUrl())
                .defaultHeader("Authorization", "Bearer " + properties.apiKey())
                .requestFactory(factory).build();
    }

    public WhisperResponse transcribe(byte[] pcm, int sampleRate) {
        byte[] wav = AudioConverter.addWavHeader(pcm, sampleRate, 1, 16);
        var parts = new LinkedMultiValueMap<String, Object>();
        parts.add("file", new ByteArrayResource(wav) {
            @Override public String getFilename() { return "audio.wav"; }
        });
        parts.add("model", properties.sttModel());
        parts.add("response_format", "verbose_json");
        var result = ProviderRetry.execute(maxRetries, () -> client.post().uri("/audio/transcriptions")
                .contentType(MediaType.MULTIPART_FORM_DATA).body(parts)
                .retrieve().body(Transcription.class));
        if (result == null) throw new RestClientException("Groq returned an empty transcription");
        return new WhisperResponse(result.text(), result.language());
    }

    public String generate(String model, String system, String prompt, double temperature, int maxTokens,
                           boolean json) {
        var request = new HashMap<String, Object>(Map.of(
                "model", model,
                "messages", List.of(Map.of("role", "system", "content", system),
                        Map.of("role", "user", "content", prompt)),
                "temperature", temperature,
                "max_completion_tokens", maxTokens));
        // These models reason before answering; keep that short to save the free plan's tokens and time.
        if (model.startsWith("openai/gpt-oss")) request.put("reasoning_effort", "low");
        if (json) request.put("response_format", Map.of("type", "json_object"));
        var result = ProviderRetry.execute(maxRetries, () -> client.post().uri("/chat/completions").body(request)
                .retrieve().body(ChatResponse.class));
        if (result == null || result.choices() == null || result.choices().isEmpty()
                || result.choices().getFirst().message() == null
                || result.choices().getFirst().message().content() == null) {
            throw new RestClientException("Groq returned an invalid chat response");
        }
        return result.choices().getFirst().message().content();
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Transcription(String text, String language) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    record ChatResponse(List<Choice> choices) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Choice(Message message) {}
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Message(String content) {}
}
