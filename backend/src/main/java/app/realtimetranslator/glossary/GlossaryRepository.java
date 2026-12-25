package app.realtimetranslator.glossary;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface GlossaryRepository extends JpaRepository<GlossaryTerm, UUID> {
    List<GlossaryTerm> findAllByOrderByCreatedAtAsc();
}
