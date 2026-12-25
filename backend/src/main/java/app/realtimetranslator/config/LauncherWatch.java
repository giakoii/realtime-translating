package app.realtimetranslator.config;

import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Ends the backend with the desktop app that started it. The app holds the other end of
 * standard input, which Windows closes even if the app crashes. Closing the context, unlike
 * killing the process, still saves the meetings that are open.
 */
@Component
@ConditionalOnProperty(name = "app.exit-with-launcher", havingValue = "true")
@Slf4j
public class LauncherWatch {

    @EventListener
    public void onReady(ApplicationReadyEvent event) {
        Thread.ofPlatform().name("launcher-watch").daemon().start(() -> {
            waitForEnd(System.in);
            log.info("[RUN001] The desktop app is gone; shutting down");
            event.getApplicationContext().close();
        });
    }

    static void waitForEnd(InputStream input) {
        try {
            input.transferTo(OutputStream.nullOutputStream());
        } catch (IOException broken) {
            // A broken pipe means the same as its end.
        }
    }
}
