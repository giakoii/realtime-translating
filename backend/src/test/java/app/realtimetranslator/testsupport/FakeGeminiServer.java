package app.realtimetranslator.testsupport;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Function;

/**
 * In-process Gemini substitute for provider and end-to-end tests.
 * Requests are grouped by kind (transcription or text generation) from their body, so tests can
 * enqueue responses per kind in FIFO order. Supports HTTP errors, latency, and request capture.
 */
public final class FakeGeminiServer implements AutoCloseable {

    public static final String TRANSCRIPTION = "transcription";
    public static final String TEXT = "text";
    private static final String GENERATE_SUFFIX = ":generateContent";

    private final HttpServer server;
    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();
    private final Map<String, ConcurrentLinkedQueue<Response>> responses = new ConcurrentHashMap<>();
    private final Map<String, ConcurrentLinkedQueue<CapturedRequest>> requests = new ConcurrentHashMap<>();
    private final Map<String, AtomicInteger> requestCounts = new ConcurrentHashMap<>();
    private final Map<String, Function<CapturedRequest, Response>> fallbacks = new ConcurrentHashMap<>();

    public FakeGeminiServer() {
        try {
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException exception) {
            throw new IllegalStateException("Cannot create fake Gemini server", exception);
        }
        server.createContext("/", this::handle);
        server.setExecutor(executor);
        server.start();
    }

    public String baseUrl() {
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/v1beta";
    }

    public void enqueueTranscription(String text, String language) {
        enqueue(TRANSCRIPTION, 200, generateResponse(
                "{\"text\":\"" + jsonEscape(text) + "\",\"language\":\"" + jsonEscape(language) + "\"}"));
    }

    public void enqueueText(String content) {
        enqueue(TEXT, 200, generateResponse(content));
    }

    public void enqueue(String kind, int status, String body) {
        enqueue(kind, status, body, Duration.ZERO);
    }

    public void enqueue(String kind, int status, String body, Duration latency) {
        responses.computeIfAbsent(kind, ignored -> new ConcurrentLinkedQueue<>())
                .add(new Response(status, body, latency));
    }

    /** Installs unlimited deterministic responses for browser-driven full-stack tests. */
    public void useDeterministicDefaults() {
        AtomicInteger transcriptSequence = new AtomicInteger();
        AtomicInteger translationSequence = new AtomicInteger();
        fallbacks.put(TRANSCRIPTION, ignored -> new Response(200, generateResponse(
                "{\"text\":\"発言 " + transcriptSequence.getAndIncrement()
                        + "\",\"language\":\"japanese\"}"), Duration.ZERO));
        fallbacks.put(TEXT, request -> {
            String body = request.bodyAsUtf8();
            String content;
            if (body.contains("replies")) {
                content = "{\"replies\":[{\"japanese\":\"確認いたします。\",\"reading\":\"Kakunin itashimasu.\","
                        + "\"note\":\"Với khách hàng\"}]}";
            } else if (body.contains("sources")) {
                content = "{\"answer\":\"Câu trả lời kiểm thử\",\"sources\":[0]}";
            } else if (body.contains("responseMimeType")) {
                content = "{\"content\":\"## Tóm tắt kiểm thử\",\"actionItems\":["
                        + "{\"who\":\"Lan\",\"what\":\"Review\",\"deadline\":null}]}";
            } else if (body.contains("Create one concise meeting title")) {
                content = "Cuộc họp kiểm thử";
            } else {
                content = "Bản dịch " + translationSequence.getAndIncrement();
            }
            return new Response(200, generateResponse(content), Duration.ZERO);
        });
    }

    public int requestCount(String kind) {
        return requestCounts.getOrDefault(kind, new AtomicInteger()).get();
    }

    public List<CapturedRequest> requests(String kind) {
        return List.copyOf(requests.getOrDefault(kind, new ConcurrentLinkedQueue<>()));
    }

    @Override
    public void close() {
        server.stop(0);
        executor.shutdownNow();
    }

    private void handle(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        byte[] requestBody = exchange.getRequestBody().readAllBytes();
        CapturedRequest captured = new CapturedRequest(
                exchange.getRequestMethod(),
                path,
                exchange.getRequestHeaders().entrySet().stream()
                        .collect(java.util.stream.Collectors.toUnmodifiableMap(
                                Map.Entry::getKey,
                                entry -> List.copyOf(entry.getValue()))),
                requestBody);

        String kind = path.endsWith(GENERATE_SUFFIX) ? classify(captured.bodyAsUtf8()) : "unknown";
        requests.computeIfAbsent(kind, ignored -> new ConcurrentLinkedQueue<>()).add(captured);
        requestCounts.computeIfAbsent(kind, ignored -> new AtomicInteger()).incrementAndGet();

        Response response = responses.computeIfAbsent(kind, ignored -> new ConcurrentLinkedQueue<>()).poll();
        if (response == null) {
            Function<CapturedRequest, Response> fallback = fallbacks.get(kind);
            response = fallback == null
                    ? new Response(404, "{\"error\":{\"message\":\"No canned response\"}}", Duration.ZERO)
                    : fallback.apply(captured);
        }

        try {
            if (!response.latency().isZero()) {
                Thread.sleep(response.latency());
            }
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            return;
        }

        byte[] responseBody = response.body().getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(response.status(), responseBody.length);
        exchange.getResponseBody().write(responseBody);
        exchange.close();
    }

    private static String classify(String body) {
        return body.contains("\"inlineData\"") ? TRANSCRIPTION : TEXT;
    }

    private static String generateResponse(String text) {
        return "{\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"text\":\""
                + jsonEscape(text) + "\"}]},\"finishReason\":\"STOP\"}],"
                + "\"usageMetadata\":{\"totalTokenCount\":1}}";
    }

    private static String jsonEscape(String value) {
        if (value == null) {
            return "";
        }
        return value.replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\r", "\\r")
                .replace("\n", "\\n")
                .replace("\t", "\\t");
    }

    private record Response(int status, String body, Duration latency) {
        private Response {
            body = body == null ? "" : body;
            latency = latency == null ? Duration.ZERO : latency;
        }
    }

    public record CapturedRequest(
            String method,
            String path,
            Map<String, List<String>> headers,
            byte[] body
    ) {
        public CapturedRequest {
            headers = Map.copyOf(headers);
            body = body.clone();
        }

        @Override
        public byte[] body() {
            return body.clone();
        }

        public String bodyAsUtf8() {
            return new String(body, StandardCharsets.UTF_8);
        }
    }
}
