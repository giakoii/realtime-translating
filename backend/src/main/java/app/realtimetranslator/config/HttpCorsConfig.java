package app.realtimetranslator.config;

import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.Arrays;

/**
 * Lets the installed desktop app use the history and glossary. Its pages have no dev-server
 * proxy, so the browser engine calls /api from another origin. The allowed origins are
 * the same list the WebSocket accepts.
 */
@Configuration
@RequiredArgsConstructor
public class HttpCorsConfig implements WebMvcConfigurer {

    private final AppProperties properties;

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOrigins(Arrays.stream(properties.websocket().allowedOrigins().split(","))
                        .map(String::trim).filter(value -> !value.isEmpty()).toArray(String[]::new))
                .allowedMethods("GET", "POST", "DELETE");
    }
}
