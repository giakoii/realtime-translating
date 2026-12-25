package app.realtimetranslator.glossary;

import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/glossary")
@RequiredArgsConstructor
public class GlossaryController {
    private final Glossary glossary;

    @GetMapping
    public List<Term> list() {
        return glossary.terms().stream().map(Term::from).toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Term add(@RequestBody NewTerm term) {
        try {
            return Term.from(glossary.add(clean(term.japanese()), clean(term.vietnamese())));
        } catch (IllegalStateException rejected) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, rejected.getMessage());
        }
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void remove(@PathVariable UUID id) {
        glossary.remove(id);
    }

    /** Terms become single prompt lines, so line breaks and repeated spaces are removed. */
    private static String clean(String value) {
        String text = value == null ? "" : value.replaceAll("[\\s\\p{Z}\\p{Cc}]+", " ").strip();
        if (text.isEmpty() || text.length() > GlossaryTerm.MAX_LENGTH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Both sides need 1 to 100 characters");
        }
        return text;
    }

    public record NewTerm(String japanese, String vietnamese) {}
    public record Term(UUID id, String japanese, String vietnamese) {
        static Term from(GlossaryTerm term) {
            return new Term(term.getId(), term.getJapanese(), term.getVietnamese());
        }
    }
}
