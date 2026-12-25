package app.realtimetranslator.history;

import app.realtimetranslator.session.entity.MeetingEntity;
import app.realtimetranslator.session.entity.MessageEntity;
import app.realtimetranslator.session.entity.SummaryEntity;
import app.realtimetranslator.session.repository.MeetingRepository;
import app.realtimetranslator.session.repository.MessageRepository;
import app.realtimetranslator.session.repository.SummaryRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;

@RestController
@RequestMapping("/api/sessions")
@RequiredArgsConstructor
public class SessionHistoryController {
    private final MeetingRepository meetings;
    private final MessageRepository messages;
    private final SummaryRepository summaries;

    @GetMapping
    public HistoryPage list(@RequestParam(defaultValue = "0") int page,
                            @RequestParam(defaultValue = "20") int size) {
        if (page < 0 || size < 1 || size > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid pagination");
        }
        var result = meetings.findByEndedAtIsNotNullOrderByStartedAtDescIdDesc(PageRequest.of(page, size));
        return new HistoryPage(result.getContent().stream().map(Meeting::from).toList(), page, result.hasNext());
    }

    @GetMapping("/{sessionId}")
    public Meeting detail(@PathVariable String sessionId) {
        return Meeting.from(findMeeting(sessionId));
    }

    @GetMapping("/{sessionId}/transcript")
    public List<TranscriptLine> transcript(@PathVariable String sessionId) {
        findMeeting(sessionId);
        return messages.findBySessionIdOrderBySequenceNumberAsc(sessionId).stream().map(TranscriptLine::from).toList();
    }

    @GetMapping("/{sessionId}/summaries")
    public List<Summary> summaries(@PathVariable String sessionId) {
        var meeting = findMeeting(sessionId);
        return summaries.findByMeetingIdOrderByGeneratedAtDesc(meeting.getId()).stream().map(Summary::from).toList();
    }

    private MeetingEntity findMeeting(String sessionId) {
        return meetings.findBySessionId(sessionId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Meeting not found"));
    }

    public record HistoryPage(List<Meeting> items, int page, boolean hasNext) {}
    public record Meeting(String sessionId, String title, Instant startedAt, Instant endedAt,
                          String sourceLang, String targetLang, int totalMessages, boolean transcriptExpired) {
        static Meeting from(MeetingEntity entity) {
            return new Meeting(entity.getSessionId(), entity.getTitle(), entity.getStartedAt(), entity.getEndedAt(),
                    entity.getSourceLang(), entity.getTargetLang(), entity.getTotalMessages(), entity.isTranscriptExpired());
        }
    }
    public record TranscriptLine(long sequenceNumber, String originalText, String translatedText,
                                 String sourceLang, String targetLang, Instant spokenAt, String speaker,
                                 boolean important) {
        static TranscriptLine from(MessageEntity entity) {
            return new TranscriptLine(entity.getSequenceNumber(), entity.getOriginalText(), entity.getTranslatedText(),
                    entity.getSourceLang(), entity.getTargetLang(), entity.getSpokenAt(), entity.getSpeaker(),
                    entity.isImportant());
        }
    }
    public record Summary(String triggerType, String content, String actionItems, Instant generatedAt, int messagesCount) {
        static Summary from(SummaryEntity entity) {
            return new Summary(entity.getTriggerType(), entity.getContent(), entity.getActionItems(),
                    entity.getGeneratedAt(), entity.getMessagesCount());
        }
    }
}
