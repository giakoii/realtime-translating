package app.realtimetranslator.glossary;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.UUID;

/** One fixed translation in the {@code glossary_terms} table. */
@Entity
@Table(name = "glossary_terms")
@Getter
@NoArgsConstructor
public class GlossaryTerm {
    static final int MAX_LENGTH = 100;

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(nullable = false, unique = true, length = MAX_LENGTH)
    private String japanese;

    @Column(nullable = false, length = MAX_LENGTH)
    private String vietnamese;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    public GlossaryTerm(String japanese, String vietnamese, Instant createdAt) {
        this.japanese = japanese;
        this.vietnamese = vietnamese;
        this.createdAt = createdAt;
    }
}
