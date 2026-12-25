package app.realtimetranslator.pipeline;

import app.realtimetranslator.outbound.WhisperClient;
import app.realtimetranslator.outbound.WhisperResponse;
import app.realtimetranslator.glossary.Glossary;
import app.realtimetranslator.outbound.ClientSessionRegistry;
import app.realtimetranslator.outbound.LanguageCodes;
import app.realtimetranslator.outbound.ServerMessages;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/**
 * First pipeline stage: sends audio to the speech-to-text provider.
 * Populates {@code originalText} and {@code detectedLanguage} on the context,
 * or aborts if the transcription is empty.
 */
@Slf4j
@Component
@Order(1)
@RequiredArgsConstructor
public class SpeechStage implements PipelineStage {

    private final WhisperClient whisperClient;
    private final Glossary glossary;
    private final ClientSessionRegistry registry;

    @Override
    public void process(PipelineContext context) {
        WhisperResponse response;
        try {
            response = whisperClient.transcribe(
                context.getAudioBytes(),
                context.getSampleRate(),
                glossary.lines()
            );
        } catch (Exception failure) {
            throw new SpeechRecognitionException(failure);
        }

        if (response == null || response.text() == null || response.text().isBlank()) {
            context.abort("Empty transcription");
            return;
        }

        context.setOriginalText(response.text().trim());
        var language = LanguageCodes.toIso(response.language());
        if (language.isEmpty()) {
            log.debug("[STT001] Unsupported language returned by STT: {}", response.language());
            context.abort("Unsupported language");
            registry.send(context.getSessionId(), ServerMessages.error("UNSUPPORTED_LANGUAGE",
                    "A sentence was skipped because it was not recognized as Japanese or Vietnamese.",
                    false, context.getSequenceNumber()));
            return;
        }
        context.setDetectedLanguage(language.get());
    }
}
