package com.donts.backend.agent.application.skill;

import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.donts.backend.agent.application.skill.dto.ParsedSkillDocument;
import com.donts.backend.agent.application.skill.port.SkillMarkdownParser;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.google.common.base.Utf8;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import org.apache.commons.io.FilenameUtils;
import org.apache.commons.lang3.StringUtils;

/** 校验与规范化 Agent Skill 的 SKILL.md frontmatter 与附带文本/脚本文件。 */
public final class SkillContentValidator {
  /** 单文件（含 SKILL.md）最大 UTF-8 字节数：512 KiB。 */
  public static final int MAX_SINGLE_FILE_BYTES = 512 * 1024;

  /** 单技能原始文本总字节上限（SKILL.md + 全部附带文件）：10 MiB。 */
  public static final int MAX_TOTAL_BYTES = 10 * 1024 * 1024;

  /** 单技能最大附带文件数量。 */
  public static final int MAX_ATTACHED_FILES = 500;

  /** 附带文件相对路径最大字符长度。 */
  public static final int MAX_PATH_LENGTH = 200;

  /** 附带文件最大目录深度（如 a/b/c/d/e/f/file.md 为 6 层目录，共 7 段）。 */
  public static final int MAX_DIRECTORY_DEPTH = 6;

  /** 技能简介最大字符数。 */
  public static final int MAX_DESCRIPTION_CHARS = 2048;

  /** 合法技能名模式。 */
  public static final Pattern NAME_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9_-]{0,63}$");

  /** 允许的附带文本与脚本扩展名白名单（小写）。 */
  private static final Set<String> ALLOWED_EXTENSIONS =
      Set.of(
          ".md",
          ".markdown",
          ".txt",
          ".py",
          ".sh",
          ".bash",
          ".zsh",
          ".js",
          ".mjs",
          ".cjs",
          ".jsx",
          ".ts",
          ".tsx",
          ".json",
          ".jsonc",
          ".yaml",
          ".yml",
          ".toml",
          ".csv",
          ".tsv",
          ".sql",
          ".css",
          ".scss",
          ".html",
          ".htm",
          ".svg",
          ".xml",
          ".cfg",
          ".ini",
          ".rb",
          ".go",
          ".rs",
          ".java",
          ".kt",
          ".jinja",
          ".j2",
          ".hbs",
          ".tmpl",
          ".mmd",
          ".mermaid",
          ".puml",
          ".drawio");

  private SkillContentValidator() {}

  /** 严格解码 UTF-8 字节并拒绝 NUL 二进制字符。 */
  public static String decodeUtf8Strict(byte[] bytes) {
    return tryDecodeUtf8Strict(bytes)
        .orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }

  /** 尝试严格解码 UTF-8 字节；包含 NUL 或非法 UTF-8 序列时返回空。 */
  public static Optional<String> tryDecodeUtf8Strict(byte[] bytes) {
    if (bytes == null) {
      return Optional.empty();
    }
    for (byte b : bytes) {
      if (b == 0) {
        return Optional.empty();
      }
    }
    CharsetDecoder decoder =
        StandardCharsets.UTF_8
            .newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT);
    try {
      return Optional.of(decoder.decode(ByteBuffer.wrap(bytes)).toString());
    } catch (CharacterCodingException invalid) {
      return Optional.empty();
    }
  }

  /** 计算规范化技能包（SKILL.md 与全部附带文件）的 UTF-8 总字节数。 */
  public static long totalBytes(ParsedSkillDocument document) {
    long total = Utf8.encodedLength(document.skillMd());
    for (AgentSkillFile file : document.files()) {
      total += file.size();
    }
    return total;
  }

  /**
   * 通过注入的 Markdown 解析端口仅校验 SKILL.md frontmatter 与单文件体积上限（不读取或校验附带文件）。
   *
   * @param skillMd SKILL.md 原文
   * @param parser 中立的 frontmatter 解析端口
   * @return 仅包含名称、简介与 SKILL.md 正文的规范化结果（files 为空列表）
   */
  public static ParsedSkillDocument validateSkillMd(String skillMd, SkillMarkdownParser parser) {
    if (StringUtils.isBlank(skillMd) || skillMd.indexOf('\0') >= 0 || parser == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    int skillMdBytes = Utf8.encodedLength(skillMd);
    if (skillMdBytes > MAX_SINGLE_FILE_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    SkillMarkdownParser.ParsedFrontmatter parsed;
    try {
      parsed = parser.parse(skillMd);
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (parsed == null || !parsed.hasFrontmatter()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Map<String, Object> metadata = parsed.metadata();
    String name = extractString(metadata, "name");
    if (name == null || !NAME_PATTERN.matcher(name).matches()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String cleanDescription = requireValidDescription(metadata);
    return new ParsedSkillDocument(name, cleanDescription, skillMd, List.of());
  }

  /**
   * 校验单个附带文件的相对路径、正文编码与单文件字节上限。
   *
   * @param input 附带文件输入
   * @return 校验并计算摘要后的附带文件
   */
  public static AgentSkillFile validateSingleAttachedFile(AgentSkillFileInput input) {
    if (input == null || input.content() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String path = validateRelativePath(input.path());
    String content = input.content();
    if (content.indexOf('\0') >= 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    byte[] contentBytes = content.getBytes(StandardCharsets.UTF_8);
    if (contentBytes.length > MAX_SINGLE_FILE_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return new AgentSkillFile(
        path, content, contentBytes.length, ContentDigests.sha256(contentBytes));
  }

  /**
   * 通过注入的 Markdown 解析端口校验 SKILL.md 与附带文件并输出规范化结果。
   *
   * @param skillMd SKILL.md 原文
   * @param rawFiles 附带文本与脚本文件输入列表
   * @param parser 中立的 frontmatter 解析端口
   * @return 校验通过的规范化技能包
   */
  public static ParsedSkillDocument validate(
      String skillMd, List<AgentSkillFileInput> rawFiles, SkillMarkdownParser parser) {
    ParsedSkillDocument header = validateSkillMd(skillMd, parser);
    int skillMdBytes = Utf8.encodedLength(header.skillMd());
    List<AgentSkillFile> validatedFiles = validateAttachedFiles(rawFiles, skillMdBytes);
    return new ParsedSkillDocument(
        header.name(), header.description(), header.skillMd(), validatedFiles);
  }

  private static String requireValidDescription(Map<String, Object> metadata) {
    String description = extractString(metadata, "description");
    if (StringUtils.isBlank(description)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String cleanDescription = normalizeInlineWhitespace(description);
    if (cleanDescription.isEmpty()
        || cleanDescription.codePointCount(0, cleanDescription.length()) > MAX_DESCRIPTION_CHARS
        || containsControlChars(cleanDescription)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return cleanDescription;
  }

  private static String normalizeInlineWhitespace(String text) {
    StringBuilder out = new StringBuilder(text.length());
    boolean pendingSpace = false;
    for (int i = 0; i < text.length(); i++) {
      char ch = text.charAt(i);
      if (ch == '\r' || ch == '\n' || ch == '\t') {
        if (!out.isEmpty()) {
          pendingSpace = true;
        }
      } else {
        if (pendingSpace) {
          if (ch != ' ') {
            out.append(' ');
          }
          pendingSpace = false;
        }
        out.append(ch);
      }
    }
    return out.toString().strip();
  }

  private static List<AgentSkillFile> validateAttachedFiles(
      List<AgentSkillFileInput> rawFiles, long skillMdBytesLength) {
    List<AgentSkillFileInput> inputs = rawFiles == null ? List.of() : rawFiles;
    if (inputs.size() > MAX_ATTACHED_FILES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    long totalBytes = skillMdBytesLength;
    Set<String> seenPaths = new HashSet<>();
    List<AgentSkillFile> validatedFiles = new ArrayList<>(inputs.size());
    for (AgentSkillFileInput input : inputs) {
      AgentSkillFile file = validateSingleFile(input, seenPaths);
      totalBytes += file.size();
      if (totalBytes > MAX_TOTAL_BYTES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      validatedFiles.add(file);
    }
    validatedFiles.sort(Comparator.comparing(AgentSkillFile::path));
    return List.copyOf(validatedFiles);
  }

  private static AgentSkillFile validateSingleFile(
      AgentSkillFileInput input, Set<String> seenPaths) {
    AgentSkillFile validated = validateSingleAttachedFile(input);
    if (!seenPaths.add(validated.path())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return validated;
  }

  /** 校验附带文件的安全相对 POSIX 路径及扩展名白名单，并规范化为 NFC。 */
  public static String validateRelativePath(String rawPath) {
    if (!isAllowedRelativePath(rawPath)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return normalizeRelativePath(rawPath);
  }

  /** 判断附带文件相对路径是否符合安全路径、深度与扩展名白名单要求（按 NFC 规范化后校验）。 */
  public static boolean isAllowedRelativePath(String rawPath) {
    if (StringUtils.isBlank(rawPath)) {
      return false;
    }
    String path = normalizeRelativePath(rawPath);
    if (!hasValidPathSyntax(path) || "skill.md".equals(path.toLowerCase(Locale.ROOT))) {
      return false;
    }
    String[] segments = path.split("/", -1);
    return hasValidSegments(segments) && hasAllowedExtension(segments[segments.length - 1]);
  }

  private static String normalizeRelativePath(String rawPath) {
    return Normalizer.normalize(rawPath.strip(), Normalizer.Form.NFC);
  }

  private static boolean hasValidPathSyntax(String path) {
    return !path.isEmpty()
        && path.length() <= MAX_PATH_LENGTH
        && !path.startsWith("/")
        && !path.endsWith("/")
        && !path.contains("\\")
        && !path.contains("//")
        && !path.contains(":")
        && !containsInvalidPathCodePoints(path);
  }

  private static boolean containsInvalidPathCodePoints(String path) {
    return path.codePoints()
        .anyMatch(ch -> Character.isISOControl(ch) || (ch >= 0xD800 && ch <= 0xDFFF));
  }

  private static boolean hasValidSegments(String[] segments) {
    if (segments.length == 0 || segments.length - 1 > MAX_DIRECTORY_DEPTH) {
      return false;
    }
    for (String segment : segments) {
      if (segment.isEmpty()
          || ".".equals(segment)
          || "..".equals(segment)
          || segment.startsWith(".")) {
        return false;
      }
    }
    return true;
  }

  private static boolean hasAllowedExtension(String fileName) {
    if (fileName.startsWith(".")) {
      return false;
    }
    String ext = FilenameUtils.getExtension(fileName);
    if (ext.isEmpty()) {
      return false;
    }
    return ALLOWED_EXTENSIONS.contains("." + ext.toLowerCase(Locale.ROOT));
  }

  private static String extractString(Map<String, Object> metadata, String key) {
    if (metadata == null) {
      return null;
    }
    Object value = metadata.get(key);
    return value instanceof String text ? text : null;
  }

  private static boolean containsControlChars(String text) {
    for (int i = 0; i < text.length(); i++) {
      char ch = text.charAt(i);
      if (ch < 0x20 || ch == 0x7F) {
        return true;
      }
    }
    return false;
  }
}
