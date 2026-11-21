package com.donts.backend.agent.application.skill;

import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.donts.backend.agent.application.skill.dto.ParsedSkillDocument;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.skill.util.MarkdownSkillParser;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** 校验与规范化 Agent Skill 的 SKILL.md frontmatter 与附带文本/脚本文件。 */
public final class SkillContentValidator {
  /** 单文件（含 SKILL.md）最大 UTF-8 字节数：128 KiB。 */
  public static final int MAX_SINGLE_FILE_BYTES = 128 * 1024;

  /** 单技能原始文本总字节上限（SKILL.md + 全部附带文件）：512 KiB。 */
  public static final int MAX_TOTAL_BYTES = 512 * 1024;

  /** 单技能最大附带文件数量。 */
  public static final int MAX_ATTACHED_FILES = 20;

  /** 附带文件相对路径最大字符长度。 */
  public static final int MAX_PATH_LENGTH = 200;

  /** 附带文件最大目录深度（如 a/b/c/d/file.md 为 4 层目录，共 5 段）。 */
  public static final int MAX_DIRECTORY_DEPTH = 4;

  /** 技能简介最大字符数。 */
  public static final int MAX_DESCRIPTION_CHARS = 512;

  /** 合法技能名模式。 */
  public static final Pattern NAME_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9_-]{0,63}$");

  /** 允许的附带文本与脚本扩展名白名单（小写）。 */
  private static final Set<String> ALLOWED_EXTENSIONS =
      Set.of(
          ".md", ".txt", ".py", ".sh", ".js", ".mjs", ".cjs", ".ts", ".json", ".yaml", ".yml",
          ".toml", ".csv", ".sql", ".css", ".html", ".xml", ".cfg", ".ini");

  private SkillContentValidator() {}

  /** 严格解码 UTF-8 字节并拒绝 NUL 二进制字符。 */
  public static String decodeUtf8Strict(byte[] bytes) {
    if (bytes == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    for (byte b : bytes) {
      if (b == 0) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    CharsetDecoder decoder =
        StandardCharsets.UTF_8
            .newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT);
    try {
      return decoder.decode(ByteBuffer.wrap(bytes)).toString();
    } catch (CharacterCodingException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /** 校验 SKILL.md 与附带文件并输出规范化结果。 */
  public static ParsedSkillDocument validate(String skillMd, List<AgentSkillFileInput> rawFiles) {
    if (skillMd == null || skillMd.isBlank() || skillMd.indexOf('\0') >= 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    byte[] skillMdBytes = skillMd.getBytes(StandardCharsets.UTF_8);
    if (skillMdBytes.length > MAX_SINGLE_FILE_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    MarkdownSkillParser.ParsedMarkdown parsed;
    try {
      parsed = MarkdownSkillParser.parse(skillMd);
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (parsed == null || !parsed.hasFrontmatter()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Map<String, Object> metadata = parsed.getMetadata();
    String name = extractString(metadata, "name");
    if (name == null || !NAME_PATTERN.matcher(name).matches()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String cleanDescription = requireValidDescription(metadata);
    List<AgentSkillFile> validatedFiles = validateAttachedFiles(rawFiles, skillMdBytes.length);
    return new ParsedSkillDocument(name, cleanDescription, skillMd, validatedFiles);
  }

  private static String requireValidDescription(Map<String, Object> metadata) {
    String description = extractString(metadata, "description");
    if (description == null || description.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String cleanDescription = description.strip();
    if (cleanDescription.codePointCount(0, cleanDescription.length()) > MAX_DESCRIPTION_CHARS
        || containsControlChars(cleanDescription)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return cleanDescription;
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
    if (input == null || input.content() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String path = validateRelativePath(input.path());
    if (!seenPaths.add(path)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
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

  /** 校验附带文件的安全相对 POSIX 路径及扩展名白名单。 */
  public static String validateRelativePath(String rawPath) {
    if (rawPath == null || rawPath.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String path = rawPath.strip();
    if (path.length() > MAX_PATH_LENGTH
        || path.startsWith("/")
        || path.endsWith("/")
        || path.contains("\\")
        || path.contains("//")
        || containsControlChars(path)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String[] segments = path.split("/", -1);
    if (segments.length == 0 || segments.length - 1 > MAX_DIRECTORY_DEPTH) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    for (String segment : segments) {
      if (segment.isEmpty()
          || ".".equals(segment)
          || "..".equals(segment)
          || segment.startsWith(".")) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    if ("skill.md".equals(path.toLowerCase(Locale.ROOT))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String fileName = segments[segments.length - 1];
    int dot = fileName.lastIndexOf('.');
    if (dot <= 0 || dot == fileName.length() - 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String extension = fileName.substring(dot).toLowerCase(Locale.ROOT);
    if (!ALLOWED_EXTENSIONS.contains(extension)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return path;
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
