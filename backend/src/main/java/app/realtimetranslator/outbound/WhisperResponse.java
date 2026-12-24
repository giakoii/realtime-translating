package app.realtimetranslator.outbound;

/**
 * Maps the JSON payload Gemini returns for a speech transcription request.
 * {@code language} is ISO 639-1 (e.g. "ja", "vi", "en").
 */
public record WhisperResponse(
        String text,
        String language
) {}
