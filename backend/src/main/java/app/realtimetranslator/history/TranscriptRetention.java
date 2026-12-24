package app.realtimetranslator.history;

import lombok.RequiredArgsConstructor;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.temporal.ChronoUnit;

/** Removes expired transcript rows in bounded batches while retaining meeting metadata. */
@Component
@ConditionalOnProperty(name = "app.retention.enabled", havingValue = "true")
@RequiredArgsConstructor
public class TranscriptRetention {
    private final JdbcTemplate jdbc;
    private final Clock clock;

    /** Each batch is one statement and commits on its own, so a large backlog holds no long transaction. */
    @Scheduled(cron = "0 0 3 * * *")
    public void cleanup() {
        var cutoff = Timestamp.from(clock.instant().minus(90, ChronoUnit.DAYS));
        int deleted;
        do {
            deleted = jdbc.update("""
                WITH batch AS MATERIALIZED (
                    SELECT msg.id, msg.meeting_id
                    FROM messages msg JOIN meetings meeting ON meeting.id = msg.meeting_id
                    WHERE meeting.ended_at IS NOT NULL AND msg.spoken_at < ?
                    ORDER BY msg.spoken_at, msg.id
                    LIMIT 1000 FOR UPDATE OF msg SKIP LOCKED
                ), marked AS (
                    UPDATE meetings SET transcript_expired = true
                    WHERE id IN (SELECT meeting_id FROM batch)
                )
                DELETE FROM messages WHERE id IN (SELECT id FROM batch)
                """, cutoff);
        } while (deleted == 1000);
    }
}
