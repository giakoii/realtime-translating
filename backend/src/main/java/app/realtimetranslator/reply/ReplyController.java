package app.realtimetranslator.reply;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@RestController
@RequiredArgsConstructor
@Slf4j
public class ReplyController {
    private static final int MAX_LENGTH = 1_000;
    private final ReplySuggester suggester;

    @PostMapping("/api/replies")
    public List<ReplySuggester.Reply> suggest(@RequestBody ReplyRequest request) {
        String text = request.text() == null ? "" : request.text().strip();
        if (text.isEmpty() || text.length() > MAX_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The text needs 1 to 1000 characters");
        }
        try {
            return suggester.suggest(request.sessionId(), text);
        } catch (RuntimeException failure) {
            log.warn("[RPL001] Reply suggestion failed: cause={}", failure.getClass().getSimpleName());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Unable to suggest a reply");
        }
    }

    public record ReplyRequest(String sessionId, String text) {}
}
