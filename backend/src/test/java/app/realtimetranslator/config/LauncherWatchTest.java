package app.realtimetranslator.config;

import org.junit.jupiter.api.Test;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.ConfigurableApplicationContext;

import java.io.InputStream;
import java.io.PipedInputStream;
import java.io.PipedOutputStream;

import static org.mockito.Mockito.after;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class LauncherWatchTest {

    @Test
    void closesTheBackendOnlyWhenTheLauncherIsGone() throws Exception {
        InputStream original = System.in;
        var context = mock(ConfigurableApplicationContext.class);
        var ready = mock(ApplicationReadyEvent.class);
        when(ready.getApplicationContext()).thenReturn(context);
        try (var launcher = new PipedOutputStream(); var input = new PipedInputStream(launcher)) {
            System.setIn(input);
            new LauncherWatch().onReady(ready);
            launcher.write(1);
            verify(context, after(300).never()).close();
            launcher.close();
            verify(context, timeout(5_000)).close();
        } finally {
            System.setIn(original);
        }
    }
}
