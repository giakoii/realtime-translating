package app.realtimetranslator;

import app.realtimetranslator.glossary.Glossary;
import app.realtimetranslator.session.entity.MeetingEntity;
import app.realtimetranslator.session.entity.MessageEntity;
import app.realtimetranslator.session.repository.MeetingRepository;
import app.realtimetranslator.session.repository.MessageRepository;
import app.realtimetranslator.session.repository.SummaryRepository;
import app.realtimetranslator.testsupport.AbstractPostgresIntegrationTest;
import app.realtimetranslator.testsupport.FakeGeminiServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.core.env.Environment;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.handler.AbstractWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                "app.buffer.flush-threshold=3",
                "app.silence.threshold-seconds=3600",
                "app.gemini.stt.max-retries=0",
                "app.gemini.translation.max-retries=0",
                "app.summary.max-retries=0",
                "app.title.max-retries=0"
        })
@ExtendWith(OutputCaptureExtension.class)
class BackendWebSocketIntegrationTest extends AbstractPostgresIntegrationTest {

    private static final FakeGeminiServer GEMINI = new FakeGeminiServer();

    @DynamicPropertySource
    static void providerProperties(DynamicPropertyRegistry registry) {
        registry.add("app.gemini.base-url", GEMINI::baseUrl);
    }

    @AfterAll
    static void stopProvider() {
        GEMINI.close();
    }

    @Autowired
    private Environment environment;

    @LocalServerPort
    private int port;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private MeetingRepository meetingRepository;

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private SummaryRepository summaryRepository;

    @BeforeEach
    void clearDatabase() {
        meetingRepository.deleteAll();
    }

    @Test
    void fullFlowAcceptsLargeFramesPreservesOrderSummarizesTitlesAndCloses(CapturedOutput output) throws Exception {
        for (int sequence = 0; sequence < 4; sequence++) {
            GEMINI.enqueueTranscription("発言 " + sequence, "japanese");
            GEMINI.enqueueText("Bản dịch " + sequence);
        }
        GEMINI.enqueueText("{\"content\":\"## Tóm tắt\",\"actionItems\":[{\"who\":\"Lan\",\"what\":\"Review\",\"deadline\":null}]}");
        GEMINI.enqueueText("Cuộc họp kiểm thử");

        BlockingQueue<String> inbound = new LinkedBlockingQueue<>();
        var client = new StandardWebSocketClient();
        WebSocketSession socket = client.execute(new AbstractWebSocketHandler() {
            @Override
            protected void handleTextMessage(WebSocketSession session, TextMessage message) {
                inbound.add(message.getPayload());
            }

            @Override
            public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
                // The explicit CLOSE_SESSION response is asserted before socket cleanup.
            }
        }, "ws://127.0.0.1:" + port + "/ws/audio").get(10, TimeUnit.SECONDS);

        String sessionId = "sess_e2e_20260917";
        byte[] pcm = deterministicPcm(100_000);
        for (int sequence = 0; sequence < 4; sequence++) {
            String frame = audioFrame(sessionId, sequence, pcm);
            assertThat(frame.getBytes(java.nio.charset.StandardCharsets.UTF_8).length)
                    .isGreaterThanOrEqualTo(130 * 1024);
            socket.sendMessage(new TextMessage(frame));
        }

        List<JsonNode> translations = awaitType(inbound, "TRANSLATION", 4, Duration.ofSeconds(20));
        assertThat(translations).extracting(node -> node.path("sequenceNumber").asLong())
                .containsExactly(0L, 1L, 2L, 3L);
        assertThat(translations).extracting(node -> node.path("translatedText").asText())
                .containsExactly("Bản dịch 0", "Bản dịch 1", "Bản dịch 2", "Bản dịch 3");

        socket.sendMessage(new TextMessage("{\"type\":\"MANUAL_SUMMARY\",\"sessionId\":\"" + sessionId + "\"}"));
        Map<String, JsonNode> summaryFrames = awaitTypes(
                inbound, Set.of("SUMMARY", "TITLE"), Duration.ofSeconds(20));
        JsonNode summaryFrame = summaryFrames.get("SUMMARY");
        JsonNode titleFrame = summaryFrames.get("TITLE");
        assertThat(summaryFrame.path("messagesCount").asInt()).isEqualTo(4);
        assertThat(summaryFrame.path("summary").path("actionItems").isArray()).isTrue();
        assertThat(titleFrame.path("title").asText()).isEqualTo("Cuộc họp kiểm thử");

        socket.sendMessage(new TextMessage("{\"type\":\"CLOSE_SESSION\",\"sessionId\":\"" + sessionId + "\"}"));
        JsonNode closeFrame = awaitType(inbound, "SESSION_CLOSED", 1, Duration.ofSeconds(20)).getFirst();
        assertThat(closeFrame.path("totalMessages").asInt()).isEqualTo(4);

        awaitCondition(Duration.ofSeconds(10), () -> meetingRepository.findBySessionId(sessionId)
                .map(meeting -> meeting.getEndedAt() != null && meeting.getTotalMessages() == 4)
                .orElse(false));

        MeetingEntity meeting = meetingRepository.findBySessionId(sessionId).orElseThrow();
        List<MessageEntity> messages = messageRepository.findBySessionIdOrderBySequenceNumberAsc(sessionId);
        assertThat(messages).extracting(MessageEntity::getSequenceNumber).containsExactly(0L, 1L, 2L, 3L);
        assertThat(summaryRepository.findByMeetingIdOrderByGeneratedAtDesc(meeting.getId())).hasSize(1);
        assertThat(meeting.getTitle()).isEqualTo("Cuộc họp kiểm thử");
        assertThat(GEMINI.requestCount(FakeGeminiServer.TRANSCRIPTION)).isEqualTo(4);
        assertThat(GEMINI.requestCount(FakeGeminiServer.TEXT)).isEqualTo(6);
        assertThat(output).doesNotContain(
                "test-key",
                "発言 0",
                Base64.getEncoder().encodeToString(pcm).substring(0, 64));

        socket.close();
    }

    @Test
    void savesASummaryFinishedAfterCloseAndEveryTranscriptAtShutdown() throws Exception {
        try (var provider = new FakeGeminiServer()) {
            provider.useDeterministicDefaults();
            var app = new SpringApplicationBuilder(RealtimeTranslatorApplication.class).run(
                    "--server.port=0", "--app.gemini.api-key=test-key", "--app.gemini.base-url=" + provider.baseUrl(),
                    "--spring.datasource.url=" + environment.getProperty("spring.datasource.url"),
                    "--spring.datasource.username=" + environment.getProperty("spring.datasource.username"),
                    "--spring.datasource.password=" + environment.getProperty("spring.datasource.password"));
            try {
                String url = "ws://127.0.0.1:" + app.getEnvironment().getProperty("local.server.port") + "/ws/audio";
                var glossary = app.getBean(Glossary.class);
                var termIds = List.of(glossary.add("発言", "phát biểu").getId(), glossary.add("田中", "Tanaka").getId());
                byte[] pcm = deterministicPcm(6_400);

                String closed = "sess_closed_early";
                BlockingQueue<String> inbound = new LinkedBlockingQueue<>();
                WebSocketSession first = connect(url, inbound);
                for (int sequence = 0; sequence < 3; sequence++) {
                    first.sendMessage(new TextMessage(audioFrame(closed, sequence, pcm)));
                }
                first.sendMessage(new TextMessage("{\"type\":\"MANUAL_SUMMARY\",\"sessionId\":\"" + closed + "\"}"));
                first.sendMessage(new TextMessage("{\"type\":\"CLOSE_SESSION\",\"sessionId\":\"" + closed + "\"}"));
                awaitCondition(Duration.ofSeconds(20), () -> summaryRepository.findAll().stream()
                        .anyMatch(summary -> summary.getMessagesCount() == 3));

                assertThat(provider.requests(FakeGeminiServer.TRANSCRIPTION)).hasSize(3).allSatisfy(request ->
                        assertThat(request.bodyAsUtf8()).contains("発言 = phát biểu", "田中 = Tanaka"));
                assertThat(provider.requests(FakeGeminiServer.TEXT).stream().map(FakeGeminiServer.CapturedRequest::bodyAsUtf8)
                        .filter(body -> !body.contains("concise meeting title"))).hasSize(4).allSatisfy(body ->
                        assertThat(body).contains("発言 = phát biểu").doesNotContain("田中"));
                termIds.forEach(glossary::remove);

                String running = "sess_still_running";
                inbound.clear();
                WebSocketSession second = connect(url, inbound);
                second.sendMessage(new TextMessage(audioFrame(running, 0, pcm, "me")));
                second.sendMessage(new TextMessage(audioFrame(running, 1, pcm, "others")));
                second.sendMessage(new TextMessage(audioFrame(running, 2, pcm)));
                second.sendMessage(new TextMessage(audioFrame(running, 3, pcm)));
                awaitType(inbound, "TRANSLATION", 4, Duration.ofSeconds(20));
                second.sendMessage(new TextMessage("{\"type\":\"MARK_IMPORTANT\",\"sessionId\":\"" + running
                        + "\",\"sequenceNumber\":1,\"important\":true}"));
                second.sendMessage(new TextMessage("{\"type\":\"MARK_IMPORTANT\",\"sessionId\":\"" + running
                        + "\",\"sequenceNumber\":99,\"important\":true}"));
                assertThat(awaitType(inbound, "ERROR", 1, Duration.ofSeconds(5)).getFirst().path("code").asString())
                        .isEqualTo("MARK_FAILED");
                assertThat(messageRepository.findBySessionIdOrderBySequenceNumberAsc(running)).isEmpty();
            } finally {
                app.close();
            }
        }

        MeetingEntity meeting = meetingRepository.findBySessionId("sess_still_running").orElseThrow();
        assertThat(meeting.getEndedAt()).isNotNull();
        assertThat(meeting.getTotalMessages()).isEqualTo(4);
        assertThat(messageRepository.findBySessionIdOrderBySequenceNumberAsc("sess_still_running"))
                .extracting(MessageEntity::getSpeaker).containsExactly("me", "others", null, null);
        assertThat(messageRepository.findBySessionIdOrderBySequenceNumberAsc("sess_still_running"))
                .extracting(MessageEntity::isImportant).containsExactly(false, true, false, false);
        assertThat(messageRepository.updateImportant("sess_still_running", 1, false)).isOne();
    }

    private String audioFrame(String sessionId, long sequence, byte[] pcm, String speaker) {
        return audioFrame(sessionId, sequence, pcm).replaceFirst("}$", ",\"speaker\":\"" + speaker + "\"}");
    }

    private WebSocketSession connect(String url, BlockingQueue<String> inbound) throws Exception {
        return new StandardWebSocketClient().execute(new AbstractWebSocketHandler() {
            @Override
            protected void handleTextMessage(WebSocketSession session, TextMessage message) {
                inbound.add(message.getPayload());
            }
        }, url).get(10, TimeUnit.SECONDS);
    }

    private String audioFrame(String sessionId, long sequence, byte[] pcm) {
        return "{\"type\":\"AUDIO_CHUNK\",\"sessionId\":\"" + sessionId
                + "\",\"data\":\"" + Base64.getEncoder().encodeToString(pcm)
                + "\",\"sampleRate\":16000,\"sequenceNumber\":" + sequence
                + ",\"capturedAt\":\"" + Instant.parse("2026-09-17T14:30:22Z").plusSeconds(sequence) + "\"}";
    }

    private byte[] deterministicPcm(int length) {
        byte[] pcm = new byte[length];
        for (int index = 0; index < length; index += 2) {
            short sample = (short) ((index / 2 * 257) % 8192 - 4096);
            pcm[index] = (byte) sample;
            pcm[index + 1] = (byte) (sample >>> 8);
        }
        return pcm;
    }

    private List<JsonNode> awaitType(
            BlockingQueue<String> inbound,
            String expectedType,
            int count,
            Duration timeout
    ) throws Exception {
        long deadline = System.nanoTime() + timeout.toNanos();
        List<JsonNode> matches = new ArrayList<>();
        while (matches.size() < count && System.nanoTime() < deadline) {
            long remainingMillis = Math.max(1, TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()));
            String payload = inbound.poll(remainingMillis, TimeUnit.MILLISECONDS);
            if (payload == null) {
                break;
            }
            JsonNode message = objectMapper.readTree(payload);
            if (expectedType.equals(message.path("type").asText())) {
                matches.add(message);
            } else if ("ERROR".equals(message.path("type").asText())) {
                throw new AssertionError("Backend returned an error while awaiting " + expectedType + ": " + payload);
            }
        }
        assertThat(matches)
                .as("%s WebSocket frame(s) of type %s", count, expectedType)
                .hasSize(count);
        return matches;
    }

    private Map<String, JsonNode> awaitTypes(
            BlockingQueue<String> inbound,
            Set<String> expectedTypes,
            Duration timeout
    ) throws Exception {
        long deadline = System.nanoTime() + timeout.toNanos();
        Map<String, JsonNode> matches = new HashMap<>();
        while (!matches.keySet().containsAll(expectedTypes) && System.nanoTime() < deadline) {
            long remainingMillis = Math.max(1, TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime()));
            String payload = inbound.poll(remainingMillis, TimeUnit.MILLISECONDS);
            if (payload == null) {
                break;
            }
            JsonNode message = objectMapper.readTree(payload);
            String type = message.path("type").asText();
            if (expectedTypes.contains(type)) {
                matches.put(type, message);
            } else if ("ERROR".equals(type)) {
                throw new AssertionError("Backend returned an error while awaiting " + expectedTypes + ": " + payload);
            }
        }
        assertThat(matches.keySet()).containsAll(expectedTypes);
        return matches;
    }

    private void awaitCondition(Duration timeout, BooleanSupplier condition) throws InterruptedException {
        long deadline = System.nanoTime() + timeout.toNanos();
        while (!condition.getAsBoolean() && System.nanoTime() < deadline) {
            Thread.sleep(50);
        }
        assertThat(condition.getAsBoolean()).isTrue();
    }
}
