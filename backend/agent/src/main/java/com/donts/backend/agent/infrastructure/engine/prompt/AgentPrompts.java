package com.donts.backend.agent.infrastructure.engine.prompt;

import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 启动时一次读取并校验全部内置提示词；运行时仅使用不可变文本，不逐请求访问文件。 */
public final class AgentPrompts {
  /** 具名模板变量，动态值只替换一次，不递归解释其中的文本。 */
  private static final Pattern PARAMETER = Pattern.compile("\\{\\{([a-z][a-z0-9_]*)}}");

  /** 本次服务加载的不可变提示词快照。 */
  private final Map<AgentPrompt, String> texts;

  AgentPrompts(ClassLoader loader) {
    Map<AgentPrompt, String> loaded = new EnumMap<>(AgentPrompt.class);
    for (AgentPrompt prompt : AgentPrompt.values()) {
      loaded.put(prompt, read(loader, prompt));
    }
    texts = Map.copyOf(loaded);
  }

  /** 延迟类初始化容器；Spring 启动 Bean 主动触发一次，不依赖首个 Agent 请求。 */
  private static final class Bundled {
    /** 与当前 JAR 同版本的唯一提示词集合。 */
    private static final AgentPrompts INSTANCE =
        new AgentPrompts(AgentPrompts.class.getClassLoader());
  }

  public static AgentPrompts bundled() {
    return Bundled.INSTANCE;
  }

  public String render(AgentPrompt prompt, Map<String, String> values) {
    if (!prompt.getParameters().equals(values.keySet())) {
      throw new IllegalArgumentException(
          "Agent prompt parameters do not match " + prompt.getPath());
    }
    Matcher matcher = PARAMETER.matcher(texts.get(prompt));
    StringBuilder result = new StringBuilder();
    while (matcher.find()) {
      String value = Objects.requireNonNull(values.get(matcher.group(1)), "Agent prompt value");
      matcher.appendReplacement(result, Matcher.quoteReplacement(value));
    }
    matcher.appendTail(result);
    return result.toString();
  }

  private static String read(ClassLoader loader, AgentPrompt prompt) {
    String path = "agent-prompts/" + prompt.getPath();
    try (InputStream input = loader.getResourceAsStream(path)) {
      if (input == null) {
        throw new IllegalStateException("Missing Agent prompt: " + path);
      }
      String text =
          StandardCharsets.UTF_8
              .newDecoder()
              .decode(ByteBuffer.wrap(input.readAllBytes()))
              .toString()
              .stripTrailing();
      if (text.isBlank()) {
        throw new IllegalStateException("Empty Agent prompt: " + path);
      }
      Set<String> parameters = new HashSet<>();
      Matcher matcher = PARAMETER.matcher(text);
      while (matcher.find()) {
        parameters.add(matcher.group(1));
      }
      if (!parameters.equals(prompt.getParameters()) || matcher.replaceAll("").contains("{{")) {
        throw new IllegalStateException("Invalid Agent prompt parameters: " + path);
      }
      return text;
    } catch (IOException error) {
      throw new IllegalStateException("Cannot read Agent prompt: " + path, error);
    }
  }
}
