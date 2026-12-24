package app.realtimetranslator.summary;

import app.realtimetranslator.config.AppProperties;
import app.realtimetranslator.events.SilenceDetected;
import app.realtimetranslator.outbound.ClientSessionRegistry;
import app.realtimetranslator.outbound.ServerMessages;
import app.realtimetranslator.pipeline.SessionTaskExecutor;
import app.realtimetranslator.session.ScriptEntry;
import app.realtimetranslator.session.SessionRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;

@Component
@Slf4j
public class SummaryListener {

    private static final String MANUAL = "manual";

    private final SessionRepository sessionRepository;
    private final SummaryGuard guard;
    private final SummaryPipeline pipeline;
    private final ClientSessionRegistry registry;
    private final AppProperties properties;
    private final SessionTaskExecutor sessionTaskExecutor;
    private final Executor summaryExecutor;

    public SummaryListener(SessionRepository sessionRepository,
                           SummaryGuard guard,
                           SummaryPipeline pipeline,
                           ClientSessionRegistry registry,
                           AppProperties properties,
                           SessionTaskExecutor sessionTaskExecutor,
                           @Qualifier("summaryExecutor") Executor summaryExecutor) {
        this.sessionRepository = sessionRepository;
        this.guard = guard;
        this.pipeline = pipeline;
        this.registry = registry;
        this.properties = properties;
        this.sessionTaskExecutor = sessionTaskExecutor;
        this.summaryExecutor = summaryExecutor;
    }

    /** Waits behind the audio already accepted, so the summary covers everything said before it. */
    @EventListener
    public void onSilenceDetected(SilenceDetected event) {
        try {
            sessionTaskExecutor.submitControl(event.getSessionId(), () -> dispatch(event));
        } catch (RejectedExecutionException ignored) {
            // Closing and closed sessions take no new summaries.
        }
    }

    private void dispatch(SilenceDetected event) {
        List<ScriptEntry> entries = snapshot(event.getSessionId());
        try {
            summaryExecutor.execute(() -> prepare(event, entries));
        } catch (RejectedExecutionException saturated) {
            // Automatic summaries wait for new audio instead.
            if (MANUAL.equals(event.getTriggerType())) {
                sendFailure(event.getSessionId());
            }
        }
    }

    private void prepare(SilenceDetected event, List<ScriptEntry> entries) {
        String sessionId = event.getSessionId();
        boolean manual = MANUAL.equals(event.getTriggerType());
        if (entries.size() < properties.summary().minEntries()) {
            if (manual) {
                sendSkipped(sessionId, "NOT_ENOUGH_CONTENT");
            }
            return;
        }

        SummaryGuard.StartResult start = guard.tryStart(sessionId, entries.size(),
                manual ? 1 : properties.summary().autoMinNewEntries());
        if (start != SummaryGuard.StartResult.STARTED) {
            if (manual) {
                sendSkipped(sessionId, start.name());
            }
            return;
        }

        generate(event, entries);
    }

    private void generate(SilenceDetected event, List<ScriptEntry> entries) {
        String sessionId = event.getSessionId();
        boolean success = false;
        try {
            pipeline.execute(sessionId, entries, event.getTriggerType());
            success = true;
        } catch (RuntimeException exception) {
            log.warn("[SUM001] Summary failed for sessionId={}, cause={}",
                    sessionId, exception.getClass().getSimpleName());
            sendFailure(sessionId);
        } finally {
            guard.finish(sessionId, success);
        }
    }

    private void sendSkipped(String sessionId, String reason) {
        registry.send(sessionId, ServerMessages.summarySkipped(reason));
    }

    private List<ScriptEntry> snapshot(String sessionId) {
        return sessionRepository.get(sessionId)
                .map(buffer -> List.copyOf(buffer.getAll()))
                .orElse(List.of());
    }

    private void sendFailure(String sessionId) {
        registry.send(sessionId, ServerMessages.error("SUMMARY_FAILED", "Unable to generate summary", true, null));
    }
}
