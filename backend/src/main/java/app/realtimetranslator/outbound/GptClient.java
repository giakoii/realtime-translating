package app.realtimetranslator.outbound;

import java.time.Duration;
import java.util.List;

import app.realtimetranslator.config.AppProperties;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

/** Text generation client for translation, summaries and titles, backed by Gemini. */
@Component
public class GptClient {
    private final AppProperties properties;
    private final GroqClient groqTranslationClient;
    private final GroqClient groqSummaryClient;
    private final GroqClient groqTitleClient;
    private final RestClient translationClient;
    private final RestClient summaryClient;
    private final RestClient titleClient;

    public GptClient(AppProperties properties) {
        this.properties = properties;
        this.groqTranslationClient = properties.groq().enabled()
                ? new GroqClient(properties.groq(), Duration.ofSeconds(properties.gemini().translation().timeoutSeconds()), properties.gemini().translation().maxRetries()) : null;
        this.groqSummaryClient = properties.groq().enabled()
                ? new GroqClient(properties.groq(), Duration.ofSeconds(properties.summary().timeoutSeconds()), properties.summary().maxRetries()) : null;
        this.groqTitleClient = properties.groq().enabled()
                ? new GroqClient(properties.groq(), Duration.ofSeconds(properties.title().timeoutSeconds()), properties.title().maxRetries()) : null;
        var gemini = properties.gemini();
        this.translationClient = GeminiHttp.newClient(gemini.baseUrl(), gemini.apiKey(),
                Duration.ofSeconds(gemini.translation().timeoutSeconds()));
        this.summaryClient = GeminiHttp.newClient(gemini.baseUrl(), gemini.apiKey(),
                Duration.ofSeconds(properties.summary().timeoutSeconds()));
        this.titleClient = GeminiHttp.newClient(gemini.baseUrl(), gemini.apiKey(),
                Duration.ofSeconds(properties.title().timeoutSeconds()));
    }

    public String translate(String text, String fromLang, String toLang, List<String> contextLines) {
        var cfg = properties.gemini().translation();
        var system = new StringBuilder("Translate spoken text from " + fromLang + " to " + toLang
                + ". Return only the translation and preserve meaning and tone.");
        if (contextLines != null && !contextLines.isEmpty()) {
            system.append("\n\nPrevious source-language context:\n").append(String.join("\n", contextLines));
        }
        if (groqTranslationClient != null) return groqTranslationClient.generate(properties.groq().translationModel(), system.toString(), text, cfg.temperature(), cfg.maxTokens());
        var request = new GeminiContent.Request(
                GeminiContent.systemText(system.toString()),
                List.of(GeminiContent.userText(text)),
                new GeminiContent.GenerationConfig(cfg.temperature(), cfg.maxTokens(), null));
        return GeminiContent.generate(translationClient, cfg.model(), request, cfg.maxRetries());
    }

    public String summarize(String systemPrompt, String transcript) {
        var cfg = properties.summary();
        if (groqSummaryClient != null) return groqSummaryClient.generate(properties.groq().summaryModel(), systemPrompt, transcript, cfg.temperature(), cfg.maxTokens());
        var request = new GeminiContent.Request(
                GeminiContent.systemText(systemPrompt),
                List.of(GeminiContent.userText(transcript)),
                new GeminiContent.GenerationConfig(cfg.temperature(), cfg.maxTokens(), "application/json"));
        return GeminiContent.generate(summaryClient, cfg.model(), request, cfg.maxRetries());
    }

    public String generateTitle(String summaryContent) {
        var cfg = properties.title();
        if (groqTitleClient != null) return groqTitleClient.generate(properties.groq().summaryModel(), "Create one concise meeting title. Return only the title, without quotes or Markdown.", summaryContent, cfg.temperature(), cfg.maxTokens());
        var request = new GeminiContent.Request(
                GeminiContent.systemText("Create one concise meeting title. "
                        + "Return only the title, without quotes or Markdown."),
                List.of(GeminiContent.userText(summaryContent)),
                new GeminiContent.GenerationConfig(cfg.temperature(), cfg.maxTokens(), null));
        return GeminiContent.generate(titleClient, cfg.model(), request, cfg.maxRetries());
    }
}
