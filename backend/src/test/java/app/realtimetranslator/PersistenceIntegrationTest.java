package app.realtimetranslator;

import app.realtimetranslator.history.TranscriptRetention;
import app.realtimetranslator.session.entity.MeetingEntity;
import app.realtimetranslator.session.entity.MessageEntity;
import app.realtimetranslator.session.entity.SummaryEntity;
import app.realtimetranslator.session.repository.MeetingRepository;
import app.realtimetranslator.session.repository.MessageRepository;
import app.realtimetranslator.session.repository.SummaryRepository;
import app.realtimetranslator.testsupport.AbstractPostgresIntegrationTest;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.time.Clock;
import java.time.ZoneOffset;
import java.util.List;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class PersistenceIntegrationTest extends AbstractPostgresIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private MeetingRepository meetingRepository;

    @Autowired
    private MessageRepository messageRepository;

    @Autowired
    private SummaryRepository summaryRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private EntityManager entityManager;

    @Autowired
    private ObjectMapper objectMapper;

    @BeforeEach
    void clearDatabase() {
        meetingRepository.deleteAll();
    }

    @Test
    void flywayV1AppliedAndJsonbActionItemsRemainAnArray() {
        Integer migrationCount = jdbcTemplate.queryForObject(
                "select count(*) from flyway_schema_history where version = '1' and success",
                Integer.class);
        assertThat(migrationCount).isEqualTo(1);

        MeetingEntity meeting = saveMeeting("jsonb-session");
        SummaryEntity summary = new SummaryEntity();
        summary.setMeetingId(meeting.getId());
        summary.setTriggerType("manual");
        summary.setContent("Summary");
        summary.setActionItems("[{\"who\":\"Lan\",\"what\":\"Review\",\"deadline\":null}]");
        summary.setMessagesCount(1);

        SummaryEntity saved = summaryRepository.saveAndFlush(summary);
        entityManager.clear();

        SummaryEntity reloaded = summaryRepository.findById(saved.getId()).orElseThrow();
        String jsonType = jdbcTemplate.queryForObject(
                "select jsonb_typeof(action_items) from summaries where id = ?",
                String.class,
                saved.getId());

        assertThat(objectMapper.readTree(reloaded.getActionItems()))
                .isEqualTo(objectMapper.readTree(summary.getActionItems()));
        assertThat(jsonType).isEqualTo("array");
    }

    @Test
    void savesAndReadsTwoHundredFiftyMessagesInSequence() {
        MeetingEntity meeting = saveMeeting("batch-250-session");
        Instant baseTime = Instant.parse("2026-09-17T14:30:22Z");
        List<MessageEntity> messages = IntStream.range(0, 250)
                .mapToObj(sequence -> message(meeting, sequence, baseTime.plusMillis(sequence)))
                .toList();

        messageRepository.saveAllAndFlush(messages);

        List<MessageEntity> reloaded = messageRepository
                .findBySessionIdOrderBySequenceNumberAsc(meeting.getSessionId());
        assertThat(reloaded).hasSize(250);
        assertThat(reloaded).extracting(MessageEntity::getSequenceNumber)
                .containsExactlyElementsOf(IntStream.range(0, 250).mapToLong(value -> value).boxed().toList());
    }

    @Test
    void deletingMeetingCascadesToMessagesAndSummaries() {
        MeetingEntity meeting = saveMeeting("cascade-session");
        messageRepository.saveAndFlush(message(meeting, 0, Instant.parse("2026-09-17T14:30:22Z")));

        SummaryEntity summary = new SummaryEntity();
        summary.setMeetingId(meeting.getId());
        summary.setTriggerType("manual");
        summary.setContent("Summary");
        summary.setActionItems("[]");
        summary.setMessagesCount(1);
        summaryRepository.saveAndFlush(summary);

        meetingRepository.deleteById(meeting.getId());
        meetingRepository.flush();

        assertThat(messageRepository.count()).isZero();
        assertThat(summaryRepository.count()).isZero();
    }

    @Test
    void titleCanOnlyBeSetOnceByAtomicDatabaseUpdate() {
        MeetingEntity meeting = saveMeeting("title-session");

        int first = meetingRepository.updateTitleIfNull(meeting.getId(), "First title");
        int second = meetingRepository.updateTitleIfNull(meeting.getId(), "Second title");
        entityManager.clear();

        assertThat(first).isOne();
        assertThat(second).isZero();
        assertThat(meetingRepository.findById(meeting.getId()).orElseThrow().getTitle())
                .isEqualTo("First title");
    }

    @Test
    void historyEndpointsReturnClosedMeetingsAndOrderedTranscript() {
        var meeting = saveMeeting("history-session");
        meeting.setEndedAt(Instant.parse("2026-09-17T15:30:22Z"));
        meeting.setTotalMessages(2);
        meetingRepository.saveAndFlush(meeting);
        saveMeeting("still-open-session");
        messageRepository.saveAllAndFlush(List.of(message(meeting, 2, Instant.now()), message(meeting, 1, Instant.now())));
        var client = RestClient.create("http://127.0.0.1:" + port);
        var page = objectMapper.readTree(client.get().uri("/api/sessions?size=1").retrieve().body(String.class));
        assertThat(page.path("items").size()).isEqualTo(1);
        assertThat(page.path("items").get(0).path("sessionId").asString()).isEqualTo("history-session");
        var transcript = objectMapper.readTree(client.get().uri("/api/sessions/history-session/transcript").retrieve().body(String.class));
        assertThat(transcript.get(0).path("sequenceNumber").asLong()).isEqualTo(1);
        assertThat(transcript.get(1).path("sequenceNumber").asLong()).isEqualTo(2);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> client.get().uri("/api/sessions/missing").retrieve().body(String.class))
                .isInstanceOf(HttpClientErrorException.NotFound.class);
    }

    @Test
    void glossaryTermsCanBeAddedListedAndRemovedButNotRepeated() {
        var client = RestClient.create("http://127.0.0.1:" + port + "/api/glossary");
        var added = addTerm(client, "{\"japanese\":\"  結合\\nテスト \",\"vietnamese\":\"kiểm thử tích hợp\"}");
        try {
            assertThat(added.path("japanese").asString()).isEqualTo("結合 テスト");
            var listed = objectMapper.readTree(client.get().retrieve().body(String.class));
            assertThat(listed.get(0)).isEqualTo(added);
            assertThat(jdbcTemplate.queryForObject("select vietnamese from glossary_terms", String.class))
                    .isEqualTo("kiểm thử tích hợp");
            org.assertj.core.api.Assertions.assertThatThrownBy(() -> addTerm(client, "{\"japanese\":\"結合 テスト\",\"vietnamese\":\"khác\"}"))
                    .isInstanceOf(HttpClientErrorException.Conflict.class);
            for (String invalid : List.of("{}", "{\"japanese\":\"語\",\"vietnamese\":\" \"}",
                    "{\"japanese\":\"" + "語".repeat(101) + "\",\"vietnamese\":\"từ\"}")) {
                org.assertj.core.api.Assertions.assertThatThrownBy(() -> addTerm(client, invalid))
                        .isInstanceOf(HttpClientErrorException.BadRequest.class);
            }
        } finally {
            client.delete().uri("/" + added.path("id").asString()).retrieve().toBodilessEntity();
        }
        assertThat(client.get().retrieve().body(String.class)).isEqualTo("[]");
        client.delete().uri("/" + added.path("id").asString()).retrieve().toBodilessEntity();
    }

    private JsonNode addTerm(RestClient client, String json) {
        return objectMapper.readTree(client.post().contentType(MediaType.APPLICATION_JSON).body(json)
                .retrieve().body(String.class));
    }

    @Test
    void meetingsLeftOpenByACrashAreEndedWithTheirSavedMessages() {
        var interrupted = saveMeeting("interrupted-session");
        saveMeeting("empty-interrupted-session");
        var finished = saveMeeting("finished-session");
        var endedAt = Instant.parse("2026-09-17T15:30:22Z");
        finished.setEndedAt(endedAt);
        meetingRepository.saveAndFlush(finished);
        messageRepository.saveAllAndFlush(List.of(message(interrupted, 1, Instant.now()), message(interrupted, 2, Instant.now())));

        assertThat(meetingRepository.endInterrupted()).isEqualTo(2);
        entityManager.clear();

        var ended = meetingRepository.findBySessionId("interrupted-session").orElseThrow();
        assertThat(ended.getEndedAt()).isAfter(ended.getStartedAt());
        assertThat(ended.getTotalMessages()).isEqualTo(2);
        var empty = meetingRepository.findBySessionId("empty-interrupted-session").orElseThrow();
        assertThat(empty.getEndedAt()).isEqualTo(empty.getStartedAt());
        assertThat(meetingRepository.findBySessionId("finished-session").orElseThrow().getEndedAt()).isEqualTo(endedAt);
    }

    @Test
    void retentionDeletesOldClosedTranscriptAndKeepsMeetingAndSummary() {
        var meeting = saveMeeting("retention-session");
        meeting.setEndedAt(Instant.parse("2026-01-02T00:00:00Z"));
        meetingRepository.saveAndFlush(meeting);
        messageRepository.saveAllAndFlush(List.of(
                message(meeting, 1, Instant.parse("2026-01-01T00:00:00Z")),
                message(meeting, 2, Instant.parse("2026-12-01T00:00:00Z"))));
        var summary = new SummaryEntity();
        summary.setMeetingId(meeting.getId());
        summary.setTriggerType("manual");
        summary.setContent("kept");
        summary.setActionItems("[]");
        summary.setMessagesCount(2);
        summaryRepository.saveAndFlush(summary);
        new TranscriptRetention(jdbcTemplate, Clock.fixed(Instant.parse("2026-12-13T00:00:00Z"), ZoneOffset.UTC)).cleanup();
        entityManager.clear();
        assertThat(messageRepository.findBySessionIdOrderBySequenceNumberAsc("retention-session"))
                .extracting(MessageEntity::getSequenceNumber).containsExactly(2L);
        assertThat(meetingRepository.findById(meeting.getId()).orElseThrow().isTranscriptExpired()).isTrue();
        assertThat(summaryRepository.findByMeetingIdOrderByGeneratedAtDesc(meeting.getId())).hasSize(1);
    }

    private MeetingEntity saveMeeting(String sessionId) {
        MeetingEntity meeting = new MeetingEntity();
        meeting.setSessionId(sessionId);
        meeting.setSourceLang("ja");
        meeting.setTargetLang("vi");
        meeting.setStartedAt(Instant.parse("2026-09-17T14:30:22Z"));
        return meetingRepository.saveAndFlush(meeting);
    }

    private MessageEntity message(MeetingEntity meeting, long sequence, Instant spokenAt) {
        MessageEntity message = new MessageEntity();
        message.setMeetingId(meeting.getId());
        message.setSessionId(meeting.getSessionId());
        message.setSequenceNumber(sequence);
        message.setOriginalText("original-" + sequence);
        message.setTranslatedText("translated-" + sequence);
        message.setSourceLang("ja");
        message.setTargetLang("vi");
        message.setSpokenAt(spokenAt);
        return message;
    }
}
