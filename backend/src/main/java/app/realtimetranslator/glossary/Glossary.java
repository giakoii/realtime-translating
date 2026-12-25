package app.realtimetranslator.glossary;

import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.text.Normalizer;
import java.time.Clock;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * The user's fixed translations. They are kept in memory so that translating a sentence
 * never waits for the database; a change applies from the next sentence.
 */
@Service
@RequiredArgsConstructor
public class Glossary {
    static final int MAX_TERMS = 100;

    private final GlossaryRepository repository;
    private final Clock clock;
    private volatile List<GlossaryTerm> terms = List.of();

    @PostConstruct
    void load() {
        terms = List.copyOf(repository.findAllByOrderByCreatedAtAsc());
    }

    public List<GlossaryTerm> terms() {
        return terms;
    }

    /** Every term as a "Japanese = Vietnamese" prompt line. */
    public List<String> lines() {
        return terms.stream().map(Glossary::line).toList();
    }

    /** Only the lines whose Japanese or Vietnamese side occurs in the text, to keep prompts short. */
    public List<String> linesFor(String text) {
        String searched = searchable(text);
        return terms.stream().filter(term -> searched.contains(searchable(term.getJapanese()))
                || containsWord(searched, searchable(term.getVietnamese()))).map(Glossary::line).toList();
    }

    /** @throws IllegalStateException when the Japanese term already exists or the glossary is full */
    public synchronized GlossaryTerm add(String japanese, String vietnamese) {
        String key = searchable(japanese);
        if (terms.size() >= MAX_TERMS
                || terms.stream().anyMatch(term -> searchable(term.getJapanese()).equals(key))) {
            throw new IllegalStateException("The term already exists or the glossary is full");
        }
        var saved = repository.save(new GlossaryTerm(japanese, vietnamese, clock.instant()));
        load();
        return saved;
    }

    public synchronized void remove(UUID id) {
        repository.deleteById(id);
        load();
    }

    private static String line(GlossaryTerm term) {
        return term.getJapanese() + " = " + term.getVietnamese();
    }

    /** Ignores case and the full-width or decomposed forms of the same characters. */
    private static String searchable(String text) {
        return Normalizer.normalize(text, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
    }

    /** Vietnamese separates words, so "an" must not match inside "lan". Japanese does not. */
    private static boolean containsWord(String text, String word) {
        return Pattern.compile("(?<![\\p{L}\\p{N}])" + Pattern.quote(word) + "(?![\\p{L}\\p{N}])").matcher(text).find();
    }
}
