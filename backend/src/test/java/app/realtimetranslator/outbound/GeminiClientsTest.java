package app.realtimetranslator.outbound;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import app.realtimetranslator.config.AppProperties;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;
import org.springframework.web.client.RestClientException;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GeminiClientsTest {
    private static final String GENERATE_PATH = "/v1beta/models/gemini-3.8-flash:generateContent";
    private HttpServer server;

    @AfterEach
    void stopServer() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void translationReturnsFirstCandidateTextAndSendsApiKeyHeader() throws Exception {
        AtomicInteger calls = start(exchange -> respond(exchange, 200, candidate("xin chao")));

        String result = new GptClient(properties(Map.of())).translate("hello", "ja", "vi", List.of("context"), List.of());

        assertEquals("xin chao", result);
        assertEquals(1, calls.get());
        assertEquals(GENERATE_PATH, lastPath.get());
        assertEquals("test-key", lastApiKey.get());
    }

    @Test
    void generateContentRequestUsesGeminiCamelCaseFields() throws Exception {
        var request = new GeminiContent.Request(
                GeminiContent.systemText("system"),
                List.of(GeminiContent.userText("hello")),
                new GeminiContent.GenerationConfig(.3, 42, "application/json"));

        String json = JsonMapper.builder().build().writeValueAsString(request);

        assertTrue(json.contains("\"systemInstruction\""));
        assertTrue(json.contains("\"maxOutputTokens\":42"));
        assertTrue(json.contains("\"responseMimeType\":\"application/json\""));
        assertFalse(json.contains("max_tokens"));
        assertFalse(json.contains("response_format"));
        assertFalse(json.contains("\"role\":null"));
    }

    @Test
    void retryPolicyRetries429ButNot400() throws Exception {
        AtomicInteger calls = start(exchange -> {
            if (callsPending() == 1) {
                respond(exchange, 429, "rate limited");
            } else {
                respond(exchange, 200, candidate("ok"));
            }
        });
        String result = new GptClient(properties(Map.of("app.gemini.translation.max-retries", "1")))
                .translate("hello", "ja", "vi", List.of(), List.of());
        assertEquals("ok", result);
        assertEquals(2, calls.get());

        server.stop(0);
        calls = start(exchange -> respond(exchange, 400, "bad request"));
        GptClient client = new GptClient(properties(Map.of("app.gemini.translation.max-retries", "2")));
        assertThrows(RestClientException.class,
                () -> client.translate("hello", "ja", "vi", List.of(), List.of()));
        assertEquals(1, calls.get());
    }

    @Test
    void rateLimitWaitsAsLongAsGeminiAsksButNotForAnExhaustedQuota() throws Exception {
        AtomicReference<String> wait = new AtomicReference<>("0.05s");
        AtomicInteger calls = start(exchange -> {
            if (callsPending() == 1) {
                respond(exchange, 429, "{\"error\":{\"details\":[{\"@type\":\"type.googleapis.com/google.rpc.RetryInfo\","
                        + "\"retryDelay\": \"" + wait.get() + "\"}]}}");
            } else {
                respond(exchange, 200, candidate("ok"));
            }
        });
        GptClient client = new GptClient(properties(Map.of("app.gemini.translation.max-retries", "1")));
        long started = System.nanoTime();
        assertEquals("ok", client.translate("hello", "ja", "vi", List.of(), List.of()));
        assertTrue(System.nanoTime() - started < 2_000_000_000L);

        calls.set(0);
        wait.set("2970s");
        assertThrows(RestClientException.class, () -> client.translate("hello", "ja", "vi", List.of(), List.of()));
        assertEquals(1, calls.get());
    }

    @Test
    void transcriptionRetriesServerErrorAndParsesJsonTextPayload() throws Exception {
        AtomicInteger calls = start(exchange -> {
            if (callsPending() == 1) {
                respond(exchange, 500, "temporary");
            } else {
                respond(exchange, 200, candidate("{\"text\":\"hello\",\"language\":\"ja\"}"));
            }
        });

        WhisperResponse result = new WhisperClient(properties(Map.of(
                "app.gemini.stt.max-retries", "1"))).transcribe(new byte[] {0, 0}, 16000, List.of());

        assertEquals("hello", result.text());
        assertEquals("ja", result.language());
        assertEquals(2, calls.get());
        assertEquals(GENERATE_PATH, lastPath.get());
    }

    @Test
    void transcriptionSendsWavAsInlineData() throws Exception {
        AtomicReference<String> body = new AtomicReference<>();
        start(exchange -> {
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            respond(exchange, 200, candidate("{\"text\":\"\",\"language\":\"\"}"));
        });

        new WhisperClient(properties(Map.of())).transcribe(new byte[] {0, 0}, 16000, List.of());

        assertTrue(body.get().contains("\"inlineData\""));
        assertTrue(body.get().contains("\"mimeType\":\"audio/wav\""));
    }

    @Test
    void glossaryIsAddedToThePromptsOnlyWhenItHasTerms() throws Exception {
        AtomicReference<String> body = new AtomicReference<>();
        start(exchange -> {
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            respond(exchange, 200, candidate("{\"text\":\"\",\"language\":\"\"}"));
        });
        var speech = new WhisperClient(properties(Map.of()));
        var text = new GptClient(properties(Map.of()));

        speech.transcribe(new byte[] {0, 0}, 16000, List.of("田中 = Tanaka"));
        assertTrue(body.get().contains("actually spoken") && body.get().contains("田中 = Tanaka"));
        speech.transcribe(new byte[] {0, 0}, 16000, List.of());
        assertFalse(body.get().contains("Japanese = Vietnamese"));

        text.translate("hello", "ja", "vi", List.of(), List.of("田中 = Tanaka"));
        assertTrue(body.get().contains("Always use these translations") && body.get().contains("田中 = Tanaka"));
        text.translate("hello", "ja", "vi", List.of(), List.of());
        assertFalse(body.get().contains("Japanese = Vietnamese"));
    }

    @Test
    void malformedResponseFailsWithoutRetry() throws Exception {
        AtomicInteger calls = start(exchange -> respond(exchange, 200, "not-json"));
        GptClient client = new GptClient(properties(Map.of("app.gemini.translation.max-retries", "2")));

        assertThrows(RestClientException.class,
                () -> client.translate("hello", "ja", "vi", List.of(), List.of()));
        assertEquals(1, calls.get());
    }

    @Test
    void malformedTranscriptionPayloadFails() throws Exception {
        start(exchange -> respond(exchange, 200, candidate("not a json object")));
        WhisperClient client = new WhisperClient(properties(Map.of()));

        assertThrows(RestClientException.class,
                () -> client.transcribe(new byte[] {0, 0}, 16000, List.of()));
    }

    @Test
    void configuredTimeoutAbortsSlowProviderCall() throws Exception {
        AtomicInteger calls = start(exchange -> {
            try {
                Thread.sleep(1_500);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
            respond(exchange, 200, candidate("late"));
        });
        GptClient client = new GptClient(properties(Map.of(
                "app.gemini.translation.timeout-seconds", "1",
                "app.gemini.translation.max-retries", "0")));

        assertThrows(RestClientException.class,
                () -> client.translate("hello", "ja", "vi", List.of(), List.of()));
        assertEquals(1, calls.get());
    }

    private static String candidate(String text) {
        return "{\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\""
                + text.replace("\\", "\\\\").replace("\"", "\\\"") + "\"}]},\"finishReason\":\"STOP\"}],"
                + "\"usageMetadata\":{\"totalTokenCount\":3}}";
    }

    private AtomicInteger currentCalls;
    private final AtomicReference<String> lastPath = new AtomicReference<>();
    private final AtomicReference<String> lastApiKey = new AtomicReference<>();

    private int callsPending() {
        return currentCalls.get();
    }

    private AtomicInteger start(ExchangeHandler handler) throws IOException {
        currentCalls = new AtomicInteger();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1beta/", exchange -> {
            currentCalls.incrementAndGet();
            lastPath.set(exchange.getRequestURI().getPath());
            lastApiKey.set(exchange.getRequestHeaders().getFirst("x-goog-api-key"));
            handler.handle(exchange);
        });
        server.start();
        return currentCalls;
    }

    private AppProperties properties(Map<String, String> overrides) {
        var values = new java.util.HashMap<String, String>();
        values.put("app.gemini.api-key", "test-key");
        values.put("app.gemini.base-url", "http://127.0.0.1:" + server.getAddress().getPort() + "/v1beta");
        values.putAll(overrides);
        return new Binder(new MapConfigurationPropertySource(values))
                .bind("app", Bindable.of(AppProperties.class)).get();
    }

    private static void respond(HttpExchange exchange, int status, String body) throws IOException {
        exchange.getRequestBody().readAllBytes();
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        exchange.getResponseBody().write(bytes);
        exchange.close();
    }

    @FunctionalInterface
    private interface ExchangeHandler {
        void handle(HttpExchange exchange) throws IOException;
    }
}
