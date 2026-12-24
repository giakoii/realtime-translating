package app.realtimetranslator.outbound;

import app.realtimetranslator.config.AppProperties;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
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
            var client = new GroqClient(properties, Duration.ofSeconds(3));
            var result = client.transcribe(new byte[]{0, 0}, 16000);
            assertEquals("こんにちは", result.text());
            assertEquals("japanese", result.language());
            assertEquals("Bearer test-key", authorization.get());
            assertTrue(transcription.get().contains("whisper-large-v3-turbo"));
            assertTrue(transcription.get().contains("RIFF"));
            assertEquals("Xin chào", client.generate(properties.translationModel(), "translate", "hello", 0.3, 500));
            assertTrue(chat.get().contains("openai/gpt-oss-20b"));
        } finally {
            server.stop(0);
        }
    }
}
