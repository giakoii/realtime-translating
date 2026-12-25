package app.realtimetranslator.inbound;

import java.time.Instant;

/**
 * Audio and control envelopes on the single session WebSocket.
 *
 * @param speaker "me" or "others" when the client records both sides of an online meeting, otherwise null
 */
public record AudioChunkDto(String type, String sessionId, String data,
                            Integer sampleRate, Long sequenceNumber, Instant capturedAt, String speaker,
                            Boolean important) {}
