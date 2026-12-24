package app.realtimetranslator.outbound;

import lombok.extern.slf4j.Slf4j;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

import java.io.IOException;
import java.time.Duration;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Retry policy shared by the Gemini and Groq clients. */
@Slf4j
public final class ProviderRetry {
    /** A longer wait means the hourly or daily quota is used up, so waiting would only stall the session. */
    private static final Duration MAX_WAIT = Duration.ofSeconds(30);
    /** Gemini puts the wait in the error body; Groq sends a Retry-After header. */
    private static final Pattern BODY_RETRY_DELAY = Pattern.compile("\"retryDelay\"\\s*:\\s*\"([0-9.]+)s\"");

    private ProviderRetry() {}

    public static <T> T execute(int maxRetries, Supplier<T> operation) {
        for (int attempt = 0; ; attempt++) {
            try {
                return operation.get();
            } catch (RestClientException failure) {
                Duration delay = retryDelay(failure, attempt);
                if (delay == null || attempt >= maxRetries) {
                    throw failure;
                }
                String detail = failure instanceof RestClientResponseException response
                        ? "status=" + response.getStatusCode().value()
                        : "cause=" + failure.getClass().getSimpleName();
                log.warn("[PROVIDER] Call failed ({}); retrying attempt {}/{} after {} ms",
                        detail, attempt + 1, maxRetries, delay.toMillis());
                sleep(delay, failure);
            }
        }
    }

    /** How long to wait before trying again, or null when retrying will not help. */
    static Duration retryDelay(RestClientException failure, int attempt) {
        long backoff = 1L << Math.min(attempt, 4);
        if (failure instanceof RestClientResponseException response && response.getStatusCode().value() == 429) {
            Duration requested = requestedDelay(response);
            Duration delay = requested == null ? Duration.ofSeconds(backoff * 2) : requested;
            return delay.compareTo(MAX_WAIT) > 0 ? null : delay;
        }
        return isTemporary(failure) ? Duration.ofMillis(backoff * 250) : null;
    }

    private static Duration requestedDelay(RestClientResponseException response) {
        var headers = response.getResponseHeaders();
        String seconds = headers == null ? null : headers.getFirst("retry-after");
        if (seconds == null) {
            Matcher body = BODY_RETRY_DELAY.matcher(response.getResponseBodyAsString());
            seconds = body.find() ? body.group(1) : null;
        }
        if (seconds == null) {
            return null;
        }
        try {
            return Duration.ofMillis((long) Math.ceil(Double.parseDouble(seconds.trim()) * 1000));
        } catch (NumberFormatException notSeconds) {
            return null;
        }
    }

    private static boolean isTemporary(RestClientException failure) {
        if (failure instanceof RestClientResponseException response) {
            return response.getStatusCode().value() >= 500;
        }
        if (failure instanceof ResourceAccessException) {
            return true;
        }
        for (Throwable cause = failure.getCause(); cause != null; cause = cause.getCause()) {
            if (cause instanceof IOException) {
                return true;
            }
        }
        return false;
    }

    private static void sleep(Duration delay, RestClientException originalFailure) {
        try {
            Thread.sleep(delay);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw originalFailure;
        }
    }
}
