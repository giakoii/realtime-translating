package app.realtimetranslator.glossary;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class GlossaryTest {
    private final List<GlossaryTerm> rows = new ArrayList<>();
    private final Glossary glossary = new Glossary(mock(GlossaryRepository.class), Clock.systemUTC());
    private Glossary filled;

    @BeforeEach
    void setUp() {
        var repository = mock(GlossaryRepository.class);
        when(repository.findAllByOrderByCreatedAtAsc()).thenAnswer(call -> List.copyOf(rows));
        when(repository.save(any())).thenAnswer(call -> {
            rows.add(call.getArgument(0));
            return call.getArgument(0);
        });
        filled = new Glossary(repository, Clock.systemUTC());
        filled.add("田中", "Tanaka");
        filled.add("安", "An");
        filled.add("API", "giao diện lập trình");
    }

    @Test
    void anEmptyGlossaryAddsNothing() {
        assertEquals(List.of(), glossary.lines());
        assertEquals(List.of(), glossary.linesFor("田中さん"));
    }

    @Test
    void findsTermsFromEitherLanguageIgnoringCaseAndWidth() {
        assertEquals(List.of("田中 = Tanaka", "API = giao diện lập trình"), filled.linesFor("田中さんがａｐｉを直します"));
        assertEquals(List.of("田中 = Tanaka", "安 = An"), filled.linesFor("Anh TANAKA hỏi an."));
        assertEquals(List.of("API = giao diện lập trình"),
                filled.linesFor(java.text.Normalizer.normalize("Giao diện lập trình mới", java.text.Normalizer.Form.NFD)));
    }

    @Test
    void doesNotFindAVietnameseTermInsideAnotherWord() {
        assertEquals(List.of(), filled.linesFor("Lan và Hoàng ăn trưa"));
    }

    @Test
    void refusesTheSameJapaneseTermAndMoreThanTheLimit() {
        assertThrows(IllegalStateException.class, () -> filled.add("ａｐｉ", "khác"));
        for (int index = rows.size(); index < Glossary.MAX_TERMS; index++) {
            filled.add("用語" + index, "từ " + index);
        }
        assertThrows(IllegalStateException.class, () -> filled.add("最後", "cuối"));
        assertEquals(Glossary.MAX_TERMS, filled.lines().size());
    }
}
