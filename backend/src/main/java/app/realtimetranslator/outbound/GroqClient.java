package app.realtimetranslator.outbound;

import app.realtimetranslator.config.AppProperties;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/** Groq transcription and chat requests using the OpenAI-compatible API. */
@Slf4j
public class GroqClient {
    /** A longer Retry-After means the hourly or daily quota is used up, so waiting would only stall the session. */
    private static final Duration MAX_RETRY_AFTER = Duration.ofSeconds(30);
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
        var result = withRetry(() -> client.post().uri("/audio/transcriptions")
                .contentType(MediaType.MULTIPART_FORM_DATA).body(parts)
                .retrieve().body(Transcription.class));
        if (result == null) throw new RestClientException("Groq returned an empty transcription");
        return new WhisperResponse(result.text(), result.language());
    }

    public String generate(String model, String system, String prompt, double temperature, int maxTokens) {
        var request = new HashMap<String, Object>(Map.of(
                "model", model,
                "messages", List.of(Map.of("role", "system", "content", system),
                        Map.of("role", "user", "content", prompt)),
                "temperature", temperature,
                "max_completion_tokens", maxTokens));
        // These models reason before answering; keep that short to save the free plan's tokens and time.
        if (model.startsWith("openai/gpt-oss")) request.put("reasoning_effort", "low");
        var result = withRetry(() -> client.post().uri("/chat/completions").body(request)
                .retrieve().body(ChatResponse.class));
        if (result == null || result.choices() == null || result.choices().isEmpty()
                || result.choices().getFirst().message() == null
                || result.choices().getFirst().message().content() == null) {
            throw new RestClientException("Groq returned an invalid chat response");
        }
        return result.choices().getFirst().message().content();
    }

    private <T> T withRetry(Supplier<T> call) {
        for (int attempt = 0; ; attempt++) {
            try {
                return call.get();
            } catch (RestClientException failure) {
                Duration delay = retryDelay(failure, attempt);
                if (delay == null || attempt >= maxRetries) throw failure;
                log.warn("[GROQ] Provider call failed; retrying attempt {}/{} after {} ms",
                        attempt + 1, maxRetries, delay.toMillis());
                try {
                    Thread.sleep(delay.toMillis());
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    throw failure;
                }
            }
        }
    }

    /** How long to wait before trying again, or null when retrying will not help. */
    static Duration retryDelay(RestClientException failure, int attempt) {
        long backoff = 1L << Math.min(attempt, 4);
        if (failure instanceof RestClientResponseException response && response.getStatusCode().value() == 429) {
            var headers = response.getResponseHeaders();
            String retryAfter = headers == null ? null : headers.getFirst("retry-after");
            Duration delay = Duration.ofSeconds(backoff * 2);
            if (retryAfter != null) {
                try {
                    delay = Duration.ofMillis((long) Math.ceil(Double.parseDouble(retryAfter.trim()) * 1000));
                } catch (NumberFormatException ignored) {
                    // Not a number of seconds: keep the backoff.
                }
            }
            return delay.compareTo(MAX_RETRY_AFTER) > 0 ? null : delay;
        }
        return GeminiRetry.isRetryable(failure) ? Duration.ofMillis(backoff * 250) : null;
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
