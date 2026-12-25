package app.realtimetranslator.history;

import app.realtimetranslator.session.repository.MessageRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequiredArgsConstructor
@Slf4j
public class MeetingQuestionController {
    private static final int MAX_LENGTH = 500;
    private final MessageRepository messages;
    private final MeetingQuestions questions;

    @PostMapping("/api/sessions/{sessionId}/questions")
    public MeetingQuestions.Answer ask(@PathVariable String sessionId, @RequestBody Question request) {
        String question = request.question() == null ? "" : request.question().strip();
        if (question.isEmpty() || question.length() > MAX_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The question needs 1 to 500 characters");
        }
        var transcript = messages.findBySessionIdOrderBySequenceNumberAsc(sessionId);
        if (transcript.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "The meeting has no transcript");
        }
        try {
            return questions.ask(transcript, question);
        } catch (RuntimeException failure) {
            log.warn("[ASK001] Question failed: sessionId={}, cause={}", sessionId, failure.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Unable to answer the question");
        }
    }

    public record Question(String question) {}
}
