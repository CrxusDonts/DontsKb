package com.donts.backend.agent.application.skill;

import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.donts.backend.agent.application.skill.dto.AgentSkillSourceKind;
import com.donts.backend.agent.application.skill.dto.ParsedSkillDocument;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** 解析上传的单文件 .md 或 .zip 技能包，防 Zip Slip 与 Zip Bomb。 */
public final class SkillArchiveReader {
  /** 单次文件上传体积上限：2 MiB。 */
  public static final int MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

  /** ZIP 最多扫描条目数（含目录与忽略项）。 */
  public static final int MAX_ZIP_ENTRIES = 64;

  /** 读入缓冲区大小。 */
  private static final int BUFFER_SIZE = 8192;

  private SkillArchiveReader() {}

  /**
   * 识别并解析上传的 .md 或 .zip 技能文件。
   *
   * @param filename 上传原始文件名
   * @param bytes 上传原始字节
   * @return 解析结果与来源类型
   */
  public static ImportedSkill read(String filename, byte[] bytes) {
    if (bytes == null || bytes.length == 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (bytes.length > MAX_UPLOAD_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    String cleanName = sanitizeFilename(filename);
    String lower = cleanName.toLowerCase(Locale.ROOT);
    if (lower.endsWith(".zip")) {
      ParsedSkillDocument parsed = readZip(bytes);
      return new ImportedSkill(AgentSkillSourceKind.UPLOAD_ZIP, cleanName, parsed);
    }
    if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
      if (bytes.length > SkillContentValidator.MAX_SINGLE_FILE_BYTES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      String content = SkillContentValidator.decodeUtf8Strict(bytes);
      ParsedSkillDocument parsed = SkillContentValidator.validate(content, List.of());
      return new ImportedSkill(AgentSkillSourceKind.UPLOAD_MD, cleanName, parsed);
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  private static ParsedSkillDocument readZip(byte[] bytes) {
    Map<String, String> entries = new LinkedHashMap<>();
    int scanned = 0;
    long totalUncompressed = 0L;
    try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes))) {
      ZipEntry entry;
      while ((entry = zip.getNextEntry()) != null) {
        if (++scanned > MAX_ZIP_ENTRIES) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
        String rawName = entry.getName();
        if (rawName == null || rawName.isBlank()) {
          continue;
        }
        if (isIgnoredArchiveEntry(rawName)) {
          zip.closeEntry();
          continue;
        }
        if (entry.isDirectory()) {
          zip.closeEntry();
          continue;
        }
        String cleanPath = sanitizeZipEntryPath(rawName);
        byte[] contentBytes = readBoundedEntry(zip, totalUncompressed);
        totalUncompressed += contentBytes.length;
        String text = SkillContentValidator.decodeUtf8Strict(contentBytes);
        if (entries.put(cleanPath, text) != null) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        zip.closeEntry();
      }
    } catch (BusinessException expected) {
      throw expected;
    } catch (IOException | IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (entries.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Map<String, String> normalized = stripSingleTopDirectory(entries);
    String skillMd = null;
    List<AgentSkillFileInput> attached = new ArrayList<>();
    for (Map.Entry<String, String> item : normalized.entrySet()) {
      String path = item.getKey();
      if ("SKILL.md".equals(path)) {
        if (skillMd != null) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        skillMd = item.getValue();
      } else {
        attached.add(new AgentSkillFileInput(path, item.getValue()));
      }
    }
    if (skillMd == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return SkillContentValidator.validate(skillMd, attached);
  }

  private static byte[] readBoundedEntry(ZipInputStream zip, long alreadyAccumulated)
      throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buffer = new byte[BUFFER_SIZE];
    int read;
    long entryBytes = 0L;
    while ((read = zip.read(buffer)) != -1) {
      entryBytes += read;
      if (entryBytes > SkillContentValidator.MAX_SINGLE_FILE_BYTES
          || alreadyAccumulated + entryBytes > SkillContentValidator.MAX_TOTAL_BYTES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      out.write(buffer, 0, read);
    }
    return out.toByteArray();
  }

  private static boolean isIgnoredArchiveEntry(String rawName) {
    String normalized = rawName.replace('\\', '/');
    if (normalized.startsWith("__MACOSX/") || normalized.contains("/__MACOSX/")) {
      return true;
    }
    String trimmed =
        normalized.endsWith("/") ? normalized.substring(0, normalized.length() - 1) : normalized;
    int lastSlash = trimmed.lastIndexOf('/');
    String base = lastSlash >= 0 ? trimmed.substring(lastSlash + 1) : trimmed;
    return ".DS_Store".equals(base) || base.startsWith("._");
  }

  private static String sanitizeZipEntryPath(String rawName) {
    if (rawName.contains("\\") || rawName.startsWith("/") || rawName.endsWith("/")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String[] segments = rawName.split("/", -1);
    for (String segment : segments) {
      if (segment.isEmpty() || ".".equals(segment) || "..".equals(segment)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      for (int i = 0; i < segment.length(); i++) {
        char ch = segment.charAt(i);
        if (ch < 0x20 || ch == 0x7F) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
      }
    }
    return rawName;
  }

  private static Map<String, String> stripSingleTopDirectory(Map<String, String> entries) {
    String sharedPrefix = null;
    for (String path : entries.keySet()) {
      int slash = path.indexOf('/');
      if (slash <= 0) {
        return entries;
      }
      String top = path.substring(0, slash);
      if (sharedPrefix == null) {
        sharedPrefix = top;
      } else if (!sharedPrefix.equals(top)) {
        return entries;
      }
    }
    if (sharedPrefix == null) {
      return entries;
    }
    int cut = sharedPrefix.length() + 1;
    Map<String, String> stripped = new LinkedHashMap<>();
    for (Map.Entry<String, String> item : entries.entrySet()) {
      String rest = item.getKey().substring(cut);
      if (rest.isEmpty() || stripped.put(rest, item.getValue()) != null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return stripped;
  }

  private static String sanitizeFilename(String rawFilename) {
    if (rawFilename == null || rawFilename.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalized = rawFilename.replace('\\', '/');
    int slash = normalized.lastIndexOf('/');
    String base = slash >= 0 ? normalized.substring(slash + 1) : normalized;
    String stripped = base.strip();
    if (stripped.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    StringBuilder safe = new StringBuilder();
    for (int i = 0; i < stripped.length() && safe.length() < 512; i++) {
      char ch = stripped.charAt(i);
      if (ch >= 0x20 && ch != 0x7F) {
        safe.append(ch);
      }
    }
    if (safe.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return safe.toString();
  }

  /**
   * 文件导入解析结果。
   *
   * @param sourceKind 来源类型（UPLOAD_MD 或 UPLOAD_ZIP）
   * @param sourceRef 脱敏后的源文件名
   * @param document 校验通过的规范化技能包
   */
  public record ImportedSkill(
      AgentSkillSourceKind sourceKind, String sourceRef, ParsedSkillDocument document) {}
}
