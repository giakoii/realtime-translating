package app.realtimetranslator.outbound;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * Request and response shapes for the Gemini {@code models.generateContent} REST method.
 * Field names follow the Gemini JSON mapping (camelCase).
 */
public final class GeminiContent {
    private static final String GENERATE_PATH = "/models/{model}:generateContent";

    private GeminiContent() {}

    /** Calls generateContent, retrying transient failures, and returns the first candidate's text. */
    public static String generate(RestClient client, String model, Request request, int maxRetries) {
        return ProviderRetry.execute(maxRetries, () -> firstText(client.post()
                .uri(GENERATE_PATH, model)
                .body(request)
                .retrieve()
                .body(Response.class)));
    }

    public static Content userText(String text) {
        return new Content("user", List.of(new Part(text, null)));
    }

    public static Content systemText(String text) {
        return new Content(null, List.of(new Part(text, null)));
    }

    public static Part audio(String base64Wav) {
        return new Part(null, new InlineData("audio/wav", base64Wav));
    }

    private static String firstText(Response response) {
        if (response == null || response.candidates() == null || response.candidates().isEmpty()
                || response.candidates().getFirst() == null
                || response.candidates().getFirst().content() == null
                || response.candidates().getFirst().content().parts() == null
                || response.candidates().getFirst().content().parts().isEmpty()
                || response.candidates().getFirst().content().parts().getFirst().text() == null) {
            throw new RestClientException("Gemini returned a malformed generateContent response");
        }
        return response.candidates().getFirst().content().parts().getFirst().text();
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Request(
            Content systemInstruction,
            List<Content> contents,
            GenerationConfig generationConfig
    ) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Content(String role, List<Part> parts) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Part(String text, InlineData inlineData) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record InlineData(String mimeType, String data) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record GenerationConfig(
            double temperature,
            int maxOutputTokens,
            String responseMimeType
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Response(List<Candidate> candidates) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Candidate(Content content) {}
}
