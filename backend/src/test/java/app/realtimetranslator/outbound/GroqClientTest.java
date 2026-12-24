package app.realtimetranslator.outbound;

import app.realtimetranslator.config.AppProperties;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.HttpClientErrorException;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;

class GroqClientTest {
    @Test
    void transcribesMultipartAndGeneratesChatWithConfiguredModels() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var authorization = new AtomicReference<String>();
        var transcription = new AtomicReference<String>();
        var chat = new AtomicReference<String>();
        server.createContext("/v1/audio/transcriptions", exchange -> {
            authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
            transcription.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.ISO_8859_1));
            byte[] response = "{\"text\":\"こんにちは\",\"language\":\"japanese\",\"duration\":1}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.createContext("/v1/chat/completions", exchange -> {
            chat.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] response = "{\"choices\":[{\"message\":{\"role\":\"assistant\",\"content\":\"Xin chào\"}}]}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();
        try {
            var properties = new AppProperties.Groq(true, "test-key", "http://127.0.0.1:" + server.getAddress().getPort() + "/v1", "whisper-large-v3-turbo", "openai/gpt-oss-20b", "openai/gpt-oss-120b");
            var client = new GroqClient(properties, Duration.ofSeconds(3), 0);
            var result = client.transcribe(new byte[]{0, 0}, 16000);
            assertEquals("こんにちは", result.text());
            assertEquals("japanese", result.language());
            assertEquals("Bearer test-key", authorization.get());
            assertTrue(transcription.get().contains("whisper-large-v3-turbo"));
            assertTrue(transcription.get().contains("RIFF"));
            assertEquals("Xin chào", client.generate(properties.translationModel(), "translate", "hello", 0.3, 500, false));
            assertTrue(chat.get().contains("openai/gpt-oss-20b"));
            assertTrue(chat.get().contains("\"reasoning_effort\":\"low\""));
            assertFalse(chat.get().contains("response_format"));
            client.generate(properties.summaryModel(), "Return JSON", "hello", 0.3, 500, true);
            assertTrue(chat.get().contains("\"response_format\":{\"type\":\"json_object\"}"));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void waitsForShortRetryAfterButNotForAnExhaustedQuota() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var calls = new AtomicInteger();
        var retryAfter = new AtomicReference<>("0.05");
        server.createContext("/v1/chat/completions", exchange -> {
            exchange.getRequestBody().readAllBytes();
            boolean limited = calls.incrementAndGet() == 1 || !"0.05".equals(retryAfter.get());
            byte[] response = (limited ? "{}" : "{\"choices\":[{\"message\":{\"content\":\"ok\"}}]}")
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            if (limited) exchange.getResponseHeaders().set("Retry-After", retryAfter.get());
            exchange.sendResponseHeaders(limited ? 429 : 200, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();
        try {
            var properties = new AppProperties.Groq(true, "test-key", "http://127.0.0.1:" + server.getAddress().getPort() + "/v1", "stt", "chat", "summary");
            var client = new GroqClient(properties, Duration.ofSeconds(3), 2);
            assertEquals("ok", client.generate("chat", "system", "hello", 0.3, 50, false));
            assertEquals(2, calls.get());

            retryAfter.set("3600");
            calls.set(0);
            assertThrows(HttpClientErrorException.TooManyRequests.class,
                    () -> client.generate("chat", "system", "hello", 0.3, 50, false));
            assertEquals(1, calls.get());
        } finally {
            server.stop(0);
        }
    }
}
