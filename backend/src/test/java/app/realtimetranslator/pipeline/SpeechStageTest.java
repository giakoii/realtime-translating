package app.realtimetranslator.pipeline;

import app.realtimetranslator.glossary.Glossary;
import app.realtimetranslator.outbound.ClientSessionRegistry;
import app.realtimetranslator.outbound.ServerMessages;
import app.realtimetranslator.outbound.WhisperClient;
import app.realtimetranslator.outbound.WhisperResponse;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class SpeechStageTest {
    private final WhisperClient client = mock(WhisperClient.class);
    private final ClientSessionRegistry registry = mock(ClientSessionRegistry.class);
    private final SpeechStage stage = new SpeechStage(client, mock(Glossary.class), registry);

    @Test
    void normalizesFullLanguageNameToIsoAndTrimsText() {
        when(client.transcribe(any(), eq(16000), any())).thenReturn(new WhisperResponse("  hello  ", "japanese"));
        PipelineContext context = context();
        stage.process(context);
        assertEquals("hello", context.getOriginalText());
        assertEquals("ja", context.getDetectedLanguage());
        assertFalse(context.isAborted());
    }

    @Test
    void unsupportedLanguageAbortsWithoutSettingDetectedLanguage() {
        when(client.transcribe(any(), anyInt(), any())).thenReturn(new WhisperResponse("hello", "english"));
        PipelineContext context = context();
        stage.process(context);
        assertTrue(context.isAborted());
        assertEquals("Unsupported language", context.getAbortReason());
        assertNull(context.getDetectedLanguage());
        verify(registry).send(eq("session_01"), argThat(message ->
                message instanceof ServerMessages.Error error && error.code().equals("UNSUPPORTED_LANGUAGE")));
    }

    @Test
    void nullOrBlankTranscriptionAborts() {
        when(client.transcribe(any(), anyInt(), any()))
                .thenReturn(null)
                .thenReturn(new WhisperResponse("  ", "vi"));
        PipelineContext first = context();
        PipelineContext second = context();
        stage.process(first);
        stage.process(second);
        assertEquals("Empty transcription", first.getAbortReason());
        assertEquals("Empty transcription", second.getAbortReason());
    }

    @Test
    void providerExceptionIsWrappedWithOriginalCause() {
        IllegalStateException cause = new IllegalStateException("provider down");
        when(client.transcribe(any(), anyInt(), any())).thenThrow(cause);
        SpeechRecognitionException thrown = assertThrows(SpeechRecognitionException.class,
                () -> stage.process(context()));
        assertSame(cause, thrown.getCause());
    }

    private PipelineContext context() {
        PipelineContext context = new PipelineContext();
        context.setSessionId("session_01");
        context.setAudioBytes(new byte[] {0, 0});
        context.setSampleRate(16000);
        return context;
    }
}
