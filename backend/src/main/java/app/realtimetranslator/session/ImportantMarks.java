package app.realtimetranslator.session;

import app.realtimetranslator.outbound.ClientSessionRegistry;
import app.realtimetranslator.outbound.ServerMessages;
import app.realtimetranslator.pipeline.SessionTaskExecutor;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/** Marks sentences in the order requested, before the session can close. */
@Service
@RequiredArgsConstructor
@Slf4j
public class ImportantMarks {
    private final SessionTaskExecutor sessionTaskExecutor;
    private final BufferPersistService persistence;
    private final ClientSessionRegistry registry;

    /** The client already shows the mark, so it is told only when the mark could not be kept. */
    public void set(String sessionId, long sequenceNumber, boolean important) {
        sessionTaskExecutor.submitControl(sessionId, () -> {
            try {
                if (persistence.setImportant(sessionId, sequenceNumber, important)) {
                    return;
                }
            } catch (RuntimeException failure) {
                log.warn("[MRK001] Mark not saved: sessionId={}, sequence={}, cause={}",
                        sessionId, sequenceNumber, failure.getClass().getSimpleName());
            }
            registry.send(sessionId, ServerMessages.error("MARK_FAILED",
                    "The sentence could not be marked.", true, sequenceNumber));
        });
    }
}
