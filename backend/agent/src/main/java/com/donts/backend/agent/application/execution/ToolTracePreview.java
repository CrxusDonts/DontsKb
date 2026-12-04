package com.donts.backend.agent.application.execution;

import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.common.json.JsonUtils;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 从结构化工具入参与输出中提取单行、有界、脱敏的人类可读摘要，避免向执行时间线吐出截断 JSON。 */
public final class ToolTracePreview {
  /** 执行详情省略非文本工具输出时附加的标记。 */
  public static final String NON_TEXT_RESULT = "\n[非文本结果]\n";

  /** 时间线单行摘要的最大字符长度。 */
  static final int PREVIEW_LIMIT = 180;

  /** 沙箱工作区路径前缀。 */
  private static final String WORKSPACE_PREFIX = SandboxFiles.WORKSPACE_ROOT + "/";

  /** 组合两段简洁摘要时的分隔符。 */
  private static final String SEPARATOR = " · ";

  /** 连续空白匹配模式，用于将多行命令或诊断压缩为单行。 */
  private static final Pattern WHITESPACE = Pattern.compile("\\s+");

  /** 从终端命令输出文本中提取退出码的匹配模式。 */
  private static final Pattern EXIT_CODE_PATTERN =
      Pattern.compile("(?i)(?:exit[ _]?code|exit|status)\\s*[:=]?\\s*(-?\\d+)");

  /** 沙箱短工作区路径前缀（用于兼容相对根目录写法）。 */
  private static final String SHORT_WORKSPACE_PREFIX = "/workspace/";

  /** Tavily 搜索工具名。 */
  private static final String TAVILY_SEARCH = "tavily_search";

  /** Tavily 网页提取工具名。 */
  private static final String TAVILY_EXTRACT = "tavily_extract";

  /** Tavily 站点爬取工具名。 */
  private static final String TAVILY_CRAWL = "tavily_crawl";

  /** Tavily 异步研究工具名。 */
  private static final String TAVILY_RESEARCH = "tavily_research";

  /** Tavily 异步研究结果查询工具名。 */
  private static final String TAVILY_RESEARCH_RESULT = "tavily_research_result";

  /** 常见路径字段名 path。 */
  private static final String FIELD_PATH = "path";

  /** 常见路径别名 file_path。 */
  private static final String FIELD_FILE_PATH_SNAKE = "file_path";

  /** 常见路径别名 filePath。 */
  private static final String FIELD_FILE_PATH_CAMEL = "filePath";

  /** 常见路径别名 workspacePath。 */
  private static final String FIELD_WORKSPACE_PATH = "workspacePath";

  /** 沙箱路径字段名 sandboxPath。 */
  private static final String FIELD_SANDBOX_PATH = "sandboxPath";

  /** 沙箱 Markdown 路径字段名 markdownSandboxPath。 */
  private static final String FIELD_MARKDOWN_SANDBOX_PATH = "markdownSandboxPath";

  /** 标题字段名 title。 */
  private static final String FIELD_TITLE = "title";

  /** 查询词字段名 query。 */
  private static final String FIELD_QUERY = "query";

  /** 知识搜索查询词字段名 q。 */
  private static final String FIELD_Q = "q";

  /** 命令字段名 command。 */
  private static final String FIELD_COMMAND = "command";

  /** 链接字段名 url。 */
  private static final String FIELD_URL = "url";

  /** 链接列表字段名 urls。 */
  private static final String FIELD_URLS = "urls";

  /** 研究主题字段名 input。 */
  private static final String FIELD_INPUT = "input";

  /** 匹配模式字段名 pattern。 */
  private static final String FIELD_PATTERN = "pattern";

  /** 作品类型字段名 kind。 */
  private static final String FIELD_KIND = "kind";

  /** 文档标识字段名 documentId。 */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /** 作品标识字段名 artifactId。 */
  private static final String FIELD_ARTIFACT_ID = "artifactId";

  /** 名称字段名 name。 */
  private static final String FIELD_NAME = "name";

  /** 外部连接工具名字段 toolName。 */
  private static final String FIELD_TOOL_NAME = "toolName";

  /** 外部连接工具名字段 tool。 */
  private static final String FIELD_TOOL = "tool";

  /** 外部连接操作名字段 action。 */
  private static final String FIELD_ACTION = "action";

  /** 外部连接标识字段 connectionId。 */
  private static final String FIELD_CONNECTION_ID = "connectionId";

  /** 候选引用字段 candidateRef。 */
  private static final String FIELD_CANDIDATE_REF = "candidateRef";

  /** 作品引用字段 artifactRef。 */
  private static final String FIELD_ARTIFACT_REF = "artifactRef";

  /** 技能名字段 skillName。 */
  private static final String FIELD_SKILL_NAME = "skillName";

  /** 技能名字段 skill_name。 */
  private static final String FIELD_SKILL_NAME_SNAKE = "skill_name";

  /** 技能内路径字段 skillPath。 */
  private static final String FIELD_SKILL_PATH = "skillPath";

  /** 收集条目标识字段 captureId。 */
  private static final String FIELD_CAPTURE_ID = "captureId";

  /** 异步研究标识字段 researchId。 */
  private static final String FIELD_RESEARCH_ID = "researchId";

  /** 历史结果引用字段 resultRef。 */
  private static final String FIELD_RESULT_REF = "resultRef";

  /** 文档能力族字段 family。 */
  private static final String FIELD_FAMILY = "family";

  /** 结构化诊断列表字段 diagnostics。 */
  private static final String FIELD_DIAGNOSTICS = "diagnostics";

  /** 结构化问题列表字段 issues。 */
  private static final String FIELD_ISSUES = "issues";

  /** 错误或诊断文案字段 message。 */
  private static final String FIELD_MESSAGE = "message";

  /** 错误字段 error。 */
  private static final String FIELD_ERROR = "error";

  /** 修正指引字段 expected。 */
  private static final String FIELD_EXPECTED = "expected";

  /** 诊断码字段 code。 */
  private static final String FIELD_CODE = "code";

  /** 返回摘要字段 summary。 */
  private static final String FIELD_SUMMARY = "summary";

  /** 目录路径别名字段 directory。 */
  private static final String FIELD_DIRECTORY = "directory";

  /** 目录路径别名字段 dir。 */
  private static final String FIELD_DIR = "dir";

  /** 退出码字段 exitCode。 */
  private static final String FIELD_EXIT_CODE_CAMEL = "exitCode";

  /** 退出码字段 exit_code。 */
  private static final String FIELD_EXIT_CODE_SNAKE = "exit_code";

  /** 通用工具入参兜底提取优先级，仅包含安全标量字段，绝不包含大段正文。 */
  private static final List<String> FALLBACK_INPUT_KEYS =
      List.of(
          FIELD_QUERY,
          FIELD_Q,
          FIELD_TITLE,
          FIELD_SANDBOX_PATH,
          FIELD_MARKDOWN_SANDBOX_PATH,
          FIELD_PATH,
          FIELD_COMMAND,
          FIELD_URL,
          FIELD_DOCUMENT_ID,
          FIELD_ARTIFACT_ID,
          FIELD_NAME,
          FIELD_CAPTURE_ID,
          FIELD_RESEARCH_ID,
          FIELD_CANDIDATE_REF,
          FIELD_ARTIFACT_REF,
          FIELD_RESULT_REF,
          FIELD_FAMILY);

  /** 需要去掉沙箱工作区绝对前缀的路径字段集合。 */
  private static final Set<String> PATH_KEYS =
      Set.of(
          FIELD_PATH,
          FIELD_FILE_PATH_SNAKE,
          FIELD_FILE_PATH_CAMEL,
          FIELD_WORKSPACE_PATH,
          FIELD_SANDBOX_PATH,
          FIELD_MARKDOWN_SANDBOX_PATH);

  private ToolTracePreview() {}

  /** 从结构化工具入参提取单行脱敏摘要；无法安全提取时返回空串，绝不回退到截断 JSON。 */
  public static String inputPreview(String toolName, Object rawInput) {
    if (!(rawInput instanceof Map<?, ?> input) || input.isEmpty()) {
      return "";
    }
    String name = toolName == null ? "" : toolName;
    String extracted = extractInput(name, input);
    return finalizePreview(extracted);
  }

  /** 从已脱敏的工具返回文本或结构化 JSON 提取单行诊断/结果摘要，避免吐出半截 JSON。 */
  public static String outputPreview(String output) {
    if (output == null || output.isBlank()) {
      return "";
    }
    String trimmed = output.strip();
    Object parsed = parseStructuredOutput(trimmed);
    if (parsed instanceof Map<?, ?> map) {
      return finalizePreview(extractOutputMap(map));
    }
    if (parsed instanceof Collection<?>) {
      return "";
    }
    if (parsed instanceof String text) {
      return finalizePreview(text);
    }
    if (parsed != null) {
      return finalizePreview(String.valueOf(parsed));
    }
    if (looksLikeTruncatedJson(trimmed)) {
      return "";
    }
    return finalizePreview(trimmed);
  }

  /**
   * 从工作区文件类工具的结构化入参中提取规范化相对路径；非文件类工具或缺少路径时返回 null。
   *
   * @param toolName 精确工具名
   * @param rawInput 脱敏后的结构化入参对象
   * @return 规范化后的相对工作区路径，未提取到时为 null
   */
  public static String extractWorkspacePath(String toolName, Object rawInput) {
    if (toolName == null || !(rawInput instanceof Map<?, ?> input) || input.isEmpty()) {
      return null;
    }
    String raw =
        switch (toolName) {
          case AgentToolNames.WRITE_FILE, AgentToolNames.EDIT_FILE, AgentToolNames.READ_FILE ->
              firstText(
                  input,
                  FIELD_PATH,
                  FIELD_FILE_PATH_SNAKE,
                  FIELD_FILE_PATH_CAMEL,
                  FIELD_WORKSPACE_PATH);
          case AgentToolNames.PUBLISH_WORKSPACE_OUTPUT, AgentToolNames.INSPECT_SANDBOX_IMAGE ->
              firstText(input, FIELD_SANDBOX_PATH, FIELD_PATH, FIELD_WORKSPACE_PATH);
          case AgentToolNames.LIST_FILES, AgentToolNames.GLOB_FILES, AgentToolNames.GREP_FILES ->
              firstText(input, FIELD_PATH, FIELD_DIRECTORY, FIELD_DIR);
          default -> "";
        };
    String normalized = normalizeWorkspacePath(raw);
    if (normalized.isEmpty()) {
      return null;
    }
    return TraceText.limit(TraceText.scrub(normalized), PREVIEW_LIMIT);
  }

  /**
   * 从终端命令工具输出（结构化 JSON 或文本）提取真实退出码；非 execute 工具或无法确认退出码时返回 null。
   *
   * @param toolName 精确工具名
   * @param output 已脱敏的工具输出或摘要文本
   * @return 整数退出码，无法解析时为 null
   */
  public static Integer extractExitCode(String toolName, String output) {
    if (!AgentToolNames.EXECUTE.equals(toolName) || output == null || output.isBlank()) {
      return null;
    }
    String trimmed = output.strip();
    Object parsed = parseStructuredOutput(trimmed);
    if (parsed instanceof Map<?, ?> map) {
      Integer fromMap = parseExitCodeFromMap(map);
      if (fromMap != null) {
        return fromMap;
      }
    }
    Matcher matcher = EXIT_CODE_PATTERN.matcher(trimmed);
    if (matcher.find()) {
      return parseInteger(matcher.group(1));
    }
    return null;
  }

  private static String extractInput(String name, Map<?, ?> input) {
    return switch (name) {
      case AgentToolNames.WRITE_FILE, AgentToolNames.EDIT_FILE, AgentToolNames.READ_FILE ->
          normalizeWorkspacePath(
              firstText(
                  input,
                  FIELD_PATH,
                  FIELD_FILE_PATH_SNAKE,
                  FIELD_FILE_PATH_CAMEL,
                  FIELD_WORKSPACE_PATH));
      case AgentToolNames.EXECUTE -> firstText(input, FIELD_COMMAND, "cmd");
      case AgentToolNames.LIST_FILES, AgentToolNames.GLOB_FILES, AgentToolNames.GREP_FILES ->
          extractSearchFiles(input);
      case AgentToolNames.PUBLISH_WORKSPACE_OUTPUT, AgentToolNames.INSPECT_SANDBOX_IMAGE ->
          extractWorkspaceOutput(input);
      case AgentToolNames.LOAD_SKILL_THROUGH_PATH -> extractSkillLoad(input);
      case TAVILY_SEARCH, AgentToolNames.SEARCH_KNOWLEDGE -> firstText(input, FIELD_QUERY, FIELD_Q);
      case TAVILY_EXTRACT, TAVILY_CRAWL, TAVILY_RESEARCH, TAVILY_RESEARCH_RESULT ->
          extractTavily(input);
      case AgentToolNames.QUERY_CONNECTION, AgentToolNames.PREPARE_CONNECTION_ACTION ->
          firstText(input, FIELD_TOOL_NAME, FIELD_TOOL, FIELD_ACTION, FIELD_CONNECTION_ID);
      case AgentToolNames.ASK_USER -> firstText(input, FIELD_TITLE);
      default -> isDocumentTool(name) ? extractDocument(input) : extractFallback(input);
    };
  }

  private static boolean isDocumentTool(String name) {
    return name.startsWith("prepare_document_")
        || name.startsWith("revise_document_")
        || name.startsWith("apply_document_")
        || name.startsWith("read_document")
        || name.startsWith("inspect_document_")
        || name.startsWith("discard_document_");
  }

  private static String extractSearchFiles(Map<?, ?> input) {
    String pattern = firstText(input, FIELD_PATTERN, "glob");
    String path = normalizeWorkspacePath(firstText(input, FIELD_PATH, FIELD_DIRECTORY, FIELD_DIR));
    if (!pattern.isEmpty() && !path.isEmpty() && !".".equals(path)) {
      return pattern + SEPARATOR + path;
    }
    return !pattern.isEmpty() ? pattern : path;
  }

  private static String extractWorkspaceOutput(Map<?, ?> input) {
    String title = text(input, FIELD_TITLE);
    String sandboxPath = normalizeWorkspacePath(firstText(input, FIELD_SANDBOX_PATH, FIELD_PATH));
    return combine(title, sandboxPath);
  }

  private static String extractTavily(Map<?, ?> input) {
    String url = text(input, FIELD_URL);
    if (!url.isEmpty()) {
      return url;
    }
    String firstUrl = firstListText(input, FIELD_URLS);
    if (!firstUrl.isEmpty()) {
      return firstUrl;
    }
    return firstText(input, FIELD_INPUT, FIELD_QUERY, FIELD_RESEARCH_ID);
  }

  private static String extractDocument(Map<?, ?> input) {
    String title = text(input, FIELD_TITLE);
    String sandboxPath =
        normalizeWorkspacePath(firstText(input, FIELD_MARKDOWN_SANDBOX_PATH, FIELD_SANDBOX_PATH));
    if (!title.isEmpty() || !sandboxPath.isEmpty()) {
      return combine(title, sandboxPath);
    }
    return firstText(input, FIELD_KIND, FIELD_DOCUMENT_ID, FIELD_CANDIDATE_REF, FIELD_ARTIFACT_REF);
  }

  private static String extractSkillLoad(Map<?, ?> input) {
    String skillName = firstText(input, FIELD_SKILL_NAME, FIELD_SKILL_NAME_SNAKE, FIELD_NAME);
    String path = firstText(input, FIELD_PATH, FIELD_SKILL_PATH, FIELD_FILE_PATH_SNAKE);
    if (!skillName.isEmpty() || !path.isEmpty()) {
      return combine(skillName, path);
    }
    return extractFallback(input);
  }

  private static String extractFallback(Map<?, ?> input) {
    for (String key : FALLBACK_INPUT_KEYS) {
      String value = text(input, key);
      if (!value.isEmpty()) {
        return PATH_KEYS.contains(key) ? normalizeWorkspacePath(value) : value;
      }
    }
    return "";
  }

  private static Object parseStructuredOutput(String trimmed) {
    String candidate = trimmed;
    int nonTextIndex = candidate.indexOf(NON_TEXT_RESULT);
    if (nonTextIndex > 0) {
      String beforeMarker = candidate.substring(0, nonTextIndex).strip();
      if (beforeMarker.startsWith("{") || beforeMarker.startsWith("[")) {
        candidate = beforeMarker;
      }
    }
    if (!(candidate.startsWith("{") || candidate.startsWith("[") || candidate.startsWith("\""))) {
      return null;
    }
    try {
      return JsonUtils.fromJson(candidate, Object.class);
    } catch (RuntimeException ignored) {
      return null;
    }
  }

  private static String extractOutputMap(Map<?, ?> map) {
    String diagnostic = extractFirstDiagnostic(map.get(FIELD_DIAGNOSTICS));
    if (!diagnostic.isEmpty()) {
      return diagnostic;
    }
    String issue = extractFirstDiagnostic(map.get(FIELD_ISSUES));
    if (!issue.isEmpty()) {
      return issue;
    }
    String message = text(map, FIELD_MESSAGE);
    if (!message.isEmpty()) {
      return message;
    }
    String error = extractError(map.get(FIELD_ERROR));
    if (!error.isEmpty()) {
      return error;
    }
    String expected = text(map, FIELD_EXPECTED);
    if (!expected.isEmpty()) {
      return expected;
    }
    String code = text(map, FIELD_CODE);
    if (!code.isEmpty()) {
      return code;
    }
    String summary = firstText(map, FIELD_SUMMARY, FIELD_TITLE);
    if (!summary.isEmpty()) {
      return summary;
    }
    return normalizeWorkspacePath(firstText(map, FIELD_SANDBOX_PATH, FIELD_PATH));
  }

  private static String extractFirstDiagnostic(Object raw) {
    if (!(raw instanceof Collection<?> items)) {
      return "";
    }
    for (Object item : items) {
      if (item instanceof Map<?, ?> entry) {
        String extracted = firstText(entry, FIELD_MESSAGE, FIELD_EXPECTED, FIELD_CODE);
        if (!extracted.isEmpty()) {
          return extracted;
        }
      } else if (item instanceof String text && !text.isBlank()) {
        return text;
      }
    }
    return "";
  }

  private static String extractError(Object raw) {
    if (raw instanceof String text && !text.isBlank()) {
      return text;
    }
    if (raw instanceof Map<?, ?> map) {
      return firstText(map, FIELD_MESSAGE, FIELD_ERROR, FIELD_EXPECTED, FIELD_CODE);
    }
    return "";
  }

  private static boolean looksLikeTruncatedJson(String text) {
    return text.startsWith("{\"") || text.startsWith("[{") || text.startsWith("[\"");
  }

  private static Integer parseExitCodeFromMap(Map<?, ?> map) {
    for (String key : List.of(FIELD_EXIT_CODE_CAMEL, FIELD_EXIT_CODE_SNAKE, FIELD_CODE)) {
      Object raw = map.get(key);
      if (raw instanceof Number number) {
        long value = number.longValue();
        if (value >= Integer.MIN_VALUE && value <= Integer.MAX_VALUE) {
          return (int) value;
        }
      } else if (raw instanceof String text) {
        Integer parsed = parseInteger(text);
        if (parsed != null) {
          return parsed;
        }
      }
    }
    return null;
  }

  private static Integer parseInteger(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    try {
      return Integer.valueOf(raw.strip());
    } catch (NumberFormatException ignored) {
      return null;
    }
  }

  private static String normalizeWorkspacePath(String raw) {
    if (raw == null || raw.isBlank()) {
      return "";
    }
    String trimmed = raw.strip();
    if (trimmed.equals(SandboxFiles.WORKSPACE_ROOT)
        || trimmed.equals(WORKSPACE_PREFIX)
        || "/workspace".equals(trimmed)
        || SHORT_WORKSPACE_PREFIX.equals(trimmed)) {
      return ".";
    }
    if (trimmed.startsWith(WORKSPACE_PREFIX)) {
      trimmed = trimmed.substring(WORKSPACE_PREFIX.length());
    } else if (trimmed.startsWith(SHORT_WORKSPACE_PREFIX)) {
      trimmed = trimmed.substring(SHORT_WORKSPACE_PREFIX.length());
    }
    if (trimmed.startsWith("./") && trimmed.length() > 2) {
      trimmed = trimmed.substring(2);
    }
    return trimmed;
  }

  private static String combine(String first, String second) {
    if (!first.isEmpty() && !second.isEmpty() && !first.equals(second)) {
      return first + SEPARATOR + second;
    }
    return !first.isEmpty() ? first : second;
  }

  private static String firstText(Map<?, ?> map, String... keys) {
    for (String key : keys) {
      String value = text(map, key);
      if (!value.isEmpty()) {
        return value;
      }
    }
    return "";
  }

  private static String firstListText(Map<?, ?> map, String key) {
    Object raw = map.get(key);
    if (!(raw instanceof Collection<?> items)) {
      return "";
    }
    for (Object item : items) {
      if (item instanceof String value && !value.isBlank()) {
        return value;
      }
    }
    return "";
  }

  private static String text(Map<?, ?> map, String key) {
    Object value = map.get(key);
    if (value instanceof String text && !text.isBlank()) {
      return text;
    }
    return "";
  }

  private static String finalizePreview(String raw) {
    if (raw == null || raw.isBlank()) {
      return "";
    }
    String scrubbed = TraceText.scrub(raw);
    String singleLine = WHITESPACE.matcher(scrubbed).replaceAll(" ").strip();
    return TraceText.limit(singleLine, PREVIEW_LIMIT);
  }
}
