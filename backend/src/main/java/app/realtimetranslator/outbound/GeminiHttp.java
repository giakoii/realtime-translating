package app.realtimetranslator.outbound;

import java.time.Duration;

import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

/** Creates isolated Gemini clients without requiring a shared RestClient.Builder bean. */
public final class GeminiHttp {
    private GeminiHttp() {}

    public static RestClient newClient(String baseUrl, String apiKey, Duration timeout) {
        var requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(timeout);
        requestFactory.setReadTimeout(timeout);
        return RestClient.builder()
                .baseUrl(baseUrl)
                .defaultHeader("x-goog-api-key", apiKey)
                .requestFactory(requestFactory)
                .build();
    }
}
