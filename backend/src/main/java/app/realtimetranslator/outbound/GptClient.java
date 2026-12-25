package app.realtimetranslator.outbound;

import app.realtimetranslator.config.AppProperties;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Duration;
import java.util.List;

/** Text generation client for translation, summaries and titles, backed by Gemini or Groq. */
@Component
public class GptClient {
    private final Model translation;
    private final Model summary;
    private final Model title;

    public GptClient(AppProperties properties) {
        var groq = properties.groq();
        var translate = properties.gemini().translation();
        var summarize = properties.summary();
        var name = properties.title();
        this.translation = model(properties, groq.translationModel(), translate.model(), translate.temperature(),
                translate.maxTokens(), translate.timeoutSeconds(), translate.maxRetries());
        this.summary = model(properties, groq.summaryModel(), summarize.model(), summarize.temperature(),
                summarize.maxTokens(), summarize.timeoutSeconds(), summarize.maxRetries());
        this.title = model(properties, groq.summaryModel(), name.model(), name.temperature(),
                name.maxTokens(), name.timeoutSeconds(), name.maxRetries());
    }

    public String translate(String text, String fromLang, String toLang, List<String> contextLines,
                            List<String> glossary) {
        var system = new StringBuilder("Translate spoken text from " + fromLang + " to " + toLang
                + ". Return only the translation and preserve meaning and tone.");
        if (contextLines != null && !contextLines.isEmpty()) {
            system.append("\n\nPrevious source-language context:\n").append(String.join("\n", contextLines));
        }
        if (!glossary.isEmpty()) {
            system.append("\n\nAlways use these translations (Japanese = Vietnamese):\n")
                    .append(String.join("\n", glossary));
        }
        return translation.generate(system.toString(), text, false);
    }

    public String summarize(String systemPrompt, String transcript) {
        return summary.generate(systemPrompt, transcript, true);
    }

    /** Answers the user directly, with the model and limits used for summaries. */
    public String answer(String systemPrompt, String input) {
        return summary.generate(systemPrompt, input, true);
    }

    public String generateTitle(String summaryContent) {
        return title.generate("Create one concise meeting title. "
                + "Return only the title, without quotes or Markdown.", summaryContent, false);
    }

    private static Model model(AppProperties properties, String groqModel, String geminiModel, double temperature,
                               int maxTokens, int timeoutSeconds, int maxRetries) {
        var timeout = Duration.ofSeconds(timeoutSeconds);
        var gemini = properties.gemini();
        return properties.groq().enabled()
                ? new Model(new GroqClient(properties.groq(), timeout, maxRetries), null,
                        groqModel, temperature, maxTokens, maxRetries)
                : new Model(null, GeminiHttp.newClient(gemini.baseUrl(), gemini.apiKey(), timeout),
                        geminiModel, temperature, maxTokens, maxRetries);
    }

    /** One purpose with its limits; exactly one of the two clients is set. */
    private record Model(GroqClient groq, RestClient gemini, String name, double temperature,
                         int maxTokens, int maxRetries) {
        String generate(String system, String prompt, boolean json) {
            if (groq != null) {
                return groq.generate(name, system, prompt, temperature, maxTokens, json);
            }
            var request = new GeminiContent.Request(
                    GeminiContent.systemText(system),
                    List.of(GeminiContent.userText(prompt)),
                    new GeminiContent.GenerationConfig(temperature, maxTokens, json ? "application/json" : null));
            return GeminiContent.generate(gemini, name, request, maxRetries);
        }
    }
}
