package app.realtimetranslator.config;

import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockServletContext;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class HttpCorsConfigTest {

    @Test
    void onlyTheAppsOwnOriginsMayReadTheHistory() throws Exception {
        try (var context = new AnnotationConfigWebApplicationContext()) {
            context.setServletContext(new MockServletContext());
            context.register(Application.class, History.class);
            context.refresh();
            var mvc = MockMvcBuilders.webAppContextSetup(context).build();

            mvc.perform(get("/api/sessions").header(HttpHeaders.ORIGIN, "http://tauri.localhost"))
                    .andExpect(status().isOk())
                    .andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, "http://tauri.localhost"));
            mvc.perform(get("/api/sessions").header(HttpHeaders.ORIGIN, "http://example.com"))
                    .andExpect(status().isForbidden());
        }
    }

    @Configuration
    @EnableWebMvc
    @EnableConfigurationProperties(AppProperties.class)
    @Import(HttpCorsConfig.class)
    static class Application {}

    @RestController
    static class History {
        @GetMapping("/api/sessions")
        String sessions() {
            return "[]";
        }
    }
}
