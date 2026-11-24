package com.donts.backend.agent.application.skill;

import com.donts.backend.agent.application.skill.dto.AgentSkillFileInput;
import com.donts.backend.agent.application.skill.dto.AgentSkillSourceKind;
import com.donts.backend.agent.application.skill.dto.DiscoveredArchiveSkill;
import com.donts.backend.agent.application.skill.dto.ParsedSkillDocument;
import com.donts.backend.agent.application.skill.port.SkillMarkdownParser;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipFile;
import org.apache.commons.compress.utils.SeekableInMemoryByteChannel;

/** 解析上传的单文件 .md 或 .zip 技能包以及远程 GitHub 仓库归档，防 Zip Slip 与 Zip Bomb。 */
public final class SkillArchiveReader {
  /** 单次本地文件上传体积上限：6 MiB（与服务端 multipart 限制对齐）。 */
  public static final int MAX_UPLOAD_BYTES = 6 * 1024 * 1024;

  /** ZIP 最多扫描条目数（含目录与忽略项）。 */
  public static final int MAX_ZIP_ENTRIES = 2500;

  /** 单次归档扫描跨全部技能解压出的总字节硬上限：32 MiB。 */
  public static final long MAX_ARCHIVE_EXTRACTED_BYTES = 32L * 1024 * 1024;

  /** 读入缓冲区大小。 */
  private static final int BUFFER_SIZE = 8192;

  /** 扫描技能目录时忽略的依赖与版本控制目录名。 */
  private static final Set<String> IGNORED_ROOT_SEGMENTS = Set.of(".git", "node_modules");

  private SkillArchiveReader() {}

  /**
   * 识别并解析上传的 .md 或 .zip 技能文件。
   *
   * @param filename 上传原始文件名
   * @param bytes 上传原始字节
   * @param parser 技能 Markdown frontmatter 解析端口
   * @return 解析结果与来源类型
   */
  public static ImportedSkill read(String filename, byte[] bytes, SkillMarkdownParser parser) {
    if (bytes == null || bytes.length == 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (bytes.length > MAX_UPLOAD_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    String cleanName = sanitizeFilename(filename);
    String lower = cleanName.toLowerCase(Locale.ROOT);
    if (lower.endsWith(".zip")) {
      List<DiscoveredArchiveSkill> discovered = discoverSkillsFromZip(bytes, null, true, parser);
      if (discovered.size() != 1) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      return new ImportedSkill(
          AgentSkillSourceKind.UPLOAD_ZIP, cleanName, discovered.getFirst().document());
    }
    if (lower.endsWith(".md") || lower.endsWith(".markdown")) {
      if (bytes.length > SkillContentValidator.MAX_SINGLE_FILE_BYTES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      String content = SkillContentValidator.decodeUtf8Strict(bytes);
      ParsedSkillDocument parsed = SkillContentValidator.validate(content, List.of(), parser);
      return new ImportedSkill(AgentSkillSourceKind.UPLOAD_MD, cleanName, parsed);
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  /**
   * 从 ZIP 归档中自动发现全部标准 SKILL.md 技能目录并按需解压提取文本与脚本文件。
   *
   * @param bytes ZIP 原始字节
   * @param subpathFilter 可选子目录过滤（例如 "skills/diagram-design"）；为空时扫描整个归档
   * @param skipUnsupportedFiles 为 true 时自动忽略技能目录内的二进制、隐藏或不支持扩展名文件
   * @param parser 技能 Markdown frontmatter 解析端口
   * @return 校验通过的技能列表（按目录路径确定性排序）
   */
  public static List<DiscoveredArchiveSkill> discoverSkillsFromZip(
      byte[] bytes,
      String subpathFilter,
      boolean skipUnsupportedFiles,
      SkillMarkdownParser parser) {
    return discoverSkillsFromZip(bytes, subpathFilter, skipUnsupportedFiles, false, parser);
  }

  /**
   * 从 ZIP 归档中按可选子目录与精确匹配模式发现并提取标准技能目录。
   *
   * @param bytes ZIP 原始字节
   * @param subpathFilter 可选子目录或精确技能目录路径
   * @param skipUnsupportedFiles 为 true 时自动忽略技能目录内的二进制、隐藏或不支持扩展名文件
   * @param exactRootMatch 为 true 时仅提取与 subpathFilter 精确相等的单一技能目录，不触发其他目录解压
   * @param parser 技能 Markdown frontmatter 解析端口
   * @return 校验通过的技能列表（按目录路径确定性排序）
   */
  public static List<DiscoveredArchiveSkill> discoverSkillsFromZip(
      byte[] bytes,
      String subpathFilter,
      boolean skipUnsupportedFiles,
      boolean exactRootMatch,
      SkillMarkdownParser parser) {
    if (bytes == null || bytes.length == 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalizedFilter = normalizeSubpathFilter(subpathFilter);
    try (ZipFile zipFile =
        ZipFile.builder().setSeekableByteChannel(new SeekableInMemoryByteChannel(bytes)).get()) {
      Map<String, ZipArchiveEntry> rawEntries = indexArchiveEntries(zipFile);
      if (rawEntries.isEmpty()) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      Map<String, ZipArchiveEntry> normalized = stripSingleTopDirectory(rawEntries);
      List<String> allRoots = findMatchedSkillRoots(normalized, "");
      if (allRoots.isEmpty()) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      List<String> matchedRoots = new ArrayList<>();
      for (String root : allRoots) {
        boolean matched =
            exactRootMatch
                ? root.equals(normalizedFilter)
                : matchesSubpathFilter(root, normalizedFilter);
        if (matched) {
          matchedRoots.add(root);
        }
      }
      if (matchedRoots.isEmpty()) {
        throw new BusinessException(exactRootMatch ? ErrorCode.NOT_FOUND : ErrorCode.INVALID_INPUT);
      }
      Map<String, List<EntryWithRelPath>> grouped = groupEntriesBySkillRoot(normalized, allRoots);
      return extractDiscoveredSkills(
          zipFile, matchedRoots, grouped, normalizedFilter, skipUnsupportedFiles, parser);
    } catch (BusinessException expected) {
      throw expected;
    } catch (IOException | IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static Map<String, ZipArchiveEntry> indexArchiveEntries(ZipFile zipFile) {
    Map<String, ZipArchiveEntry> entries = new LinkedHashMap<>();
    int scanned = 0;
    Enumeration<ZipArchiveEntry> enumeration = zipFile.getEntries();
    while (enumeration.hasMoreElements()) {
      ZipArchiveEntry entry = enumeration.nextElement();
      if (++scanned > MAX_ZIP_ENTRIES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      String rawName = entry.getName();
      if (rawName == null || rawName.isBlank() || isIgnoredArchiveEntry(rawName)) {
        continue;
      }
      if (entry.isDirectory() || entry.isUnixSymlink()) {
        continue;
      }
      String cleanPath = sanitizeZipEntryPath(rawName);
      if (entries.put(cleanPath, entry) != null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return entries;
  }

  private static List<String> findMatchedSkillRoots(
      Map<String, ZipArchiveEntry> normalized, String normalizedFilter) {
    List<String> roots = new ArrayList<>();
    for (String path : normalized.keySet()) {
      String root = extractSkillRoot(path);
      if (root == null || isIgnoredSkillRoot(root)) {
        continue;
      }
      if (matchesSubpathFilter(root, normalizedFilter)) {
        roots.add(root);
      }
    }
    Collections.sort(roots);
    return roots;
  }

  private static String extractSkillRoot(String path) {
    if ("SKILL.md".equals(path)) {
      return "";
    }
    if (path.endsWith("/SKILL.md")) {
      return path.substring(0, path.length() - "/SKILL.md".length());
    }
    return null;
  }

  private static boolean isIgnoredSkillRoot(String root) {
    if (root.isEmpty()) {
      return false;
    }
    String[] segments = root.split("/", -1);
    for (String segment : segments) {
      if (IGNORED_ROOT_SEGMENTS.contains(segment)) {
        return true;
      }
    }
    return false;
  }

  private static boolean matchesSubpathFilter(String root, String filter) {
    if (filter.isEmpty()) {
      return true;
    }
    return root.equals(filter) || root.startsWith(filter + "/");
  }

  private static Map<String, List<EntryWithRelPath>> groupEntriesBySkillRoot(
      Map<String, ZipArchiveEntry> normalized, List<String> matchedRoots) {
    Map<String, List<EntryWithRelPath>> grouped = new LinkedHashMap<>();
    for (String root : matchedRoots) {
      grouped.put(root, new ArrayList<>());
    }
    for (Map.Entry<String, ZipArchiveEntry> item : normalized.entrySet()) {
      String path = item.getKey();
      String ownerRoot = findDeepestOwningRoot(path, matchedRoots);
      if (ownerRoot == null) {
        continue;
      }
      String relPath = ownerRoot.isEmpty() ? path : path.substring(ownerRoot.length() + 1);
      grouped.get(ownerRoot).add(new EntryWithRelPath(relPath, item.getValue()));
    }
    return grouped;
  }

  private static String findDeepestOwningRoot(String path, List<String> roots) {
    String best = null;
    for (String root : roots) {
      boolean owned = root.isEmpty() || path.startsWith(root + "/");
      if (owned && (best == null || root.length() > best.length())) {
        best = root;
      }
    }
    return best;
  }

  private static List<DiscoveredArchiveSkill> extractDiscoveredSkills(
      ZipFile zipFile,
      List<String> matchedRoots,
      Map<String, List<EntryWithRelPath>> grouped,
      String normalizedFilter,
      boolean skipUnsupportedFiles,
      SkillMarkdownParser parser)
      throws IOException {
    List<DiscoveredArchiveSkill> results = new ArrayList<>();
    long[] archiveExtracted = new long[] {0L};
    BusinessException lastFailure = null;
    boolean allowSkippingBrokenFixture = normalizedFilter.isEmpty() && matchedRoots.size() > 1;
    for (String root : matchedRoots) {
      List<EntryWithRelPath> entries = grouped.get(root);
      try {
        DiscoveredArchiveSkill skill =
            extractSingleSkill(
                zipFile, root, entries, archiveExtracted, skipUnsupportedFiles, parser);
        results.add(skill);
      } catch (BusinessException failure) {
        if (!allowSkippingBrokenFixture || failure.getCode() == ErrorCode.PAYLOAD_TOO_LARGE) {
          throw failure;
        }
        lastFailure = failure;
      }
    }
    if (results.isEmpty()) {
      throw lastFailure != null ? lastFailure : new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return List.copyOf(results);
  }

  private static DiscoveredArchiveSkill extractSingleSkill(
      ZipFile zipFile,
      String root,
      List<EntryWithRelPath> entries,
      long[] archiveExtracted,
      boolean skipUnsupportedFiles,
      SkillMarkdownParser parser)
      throws IOException {
    String skillMd = null;
    List<AgentSkillFileInput> attached = new ArrayList<>();
    long skillUncompressed = 0L;
    int skippedCount = 0;

    for (EntryWithRelPath item : entries) {
      String relPath = item.relPath();
      if ("SKILL.md".equals(relPath)) {
        byte[] mdBytes =
            readBoundedEntry(zipFile, item.entry(), skillUncompressed, archiveExtracted);
        skillUncompressed += mdBytes.length;
        skillMd = SkillContentValidator.decodeUtf8Strict(mdBytes);
        continue;
      }
      if (!SkillContentValidator.isAllowedRelativePath(relPath)) {
        if (skipUnsupportedFiles) {
          skippedCount++;
          continue;
        }
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      byte[] fileBytes =
          readBoundedEntry(zipFile, item.entry(), skillUncompressed, archiveExtracted);
      Optional<String> decoded = SkillContentValidator.tryDecodeUtf8Strict(fileBytes);
      if (decoded.isEmpty()) {
        if (skipUnsupportedFiles) {
          skippedCount++;
          continue;
        }
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      skillUncompressed += fileBytes.length;
      attached.add(
          new AgentSkillFileInput(
              SkillContentValidator.validateRelativePath(relPath), decoded.get()));
    }
    if (skillMd == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ParsedSkillDocument validated = SkillContentValidator.validate(skillMd, attached, parser);
    long totalBytes = SkillContentValidator.totalBytes(validated);
    return new DiscoveredArchiveSkill(root, validated, skippedCount, totalBytes);
  }

  private static byte[] readBoundedEntry(
      ZipFile zipFile, ZipArchiveEntry entry, long skillAccumulated, long[] archiveExtracted)
      throws IOException {
    try (InputStream input = zipFile.getInputStream(entry)) {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] buffer = new byte[BUFFER_SIZE];
      int read;
      long entryBytes = 0L;
      while ((read = input.read(buffer)) != -1) {
        entryBytes += read;
        archiveExtracted[0] += read;
        if (entryBytes > SkillContentValidator.MAX_SINGLE_FILE_BYTES
            || skillAccumulated + entryBytes > SkillContentValidator.MAX_TOTAL_BYTES
            || archiveExtracted[0] > MAX_ARCHIVE_EXTRACTED_BYTES) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
        out.write(buffer, 0, read);
      }
      return out.toByteArray();
    }
  }

  private static String normalizeSubpathFilter(String rawFilter) {
    if (rawFilter == null || rawFilter.isBlank()) {
      return "";
    }
    String trimmed = rawFilter.strip();
    while (trimmed.startsWith("/")) {
      trimmed = trimmed.substring(1);
    }
    while (trimmed.endsWith("/")) {
      trimmed = trimmed.substring(0, trimmed.length() - 1);
    }
    if (trimmed.isEmpty()) {
      return "";
    }
    if (trimmed.contains("\\") || trimmed.contains("//")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String[] segments = trimmed.split("/", -1);
    for (String segment : segments) {
      if (segment.isEmpty() || ".".equals(segment) || "..".equals(segment)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return trimmed;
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

  private static Map<String, ZipArchiveEntry> stripSingleTopDirectory(
      Map<String, ZipArchiveEntry> entries) {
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
    Map<String, ZipArchiveEntry> stripped = new LinkedHashMap<>();
    for (Map.Entry<String, ZipArchiveEntry> item : entries.entrySet()) {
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
   * 归档内相对技能根目录的条目绑定。
   *
   * @param relPath 相对于技能目录的 POSIX 路径
   * @param entry 对应的 ZIP 条目元信息
   */
  private record EntryWithRelPath(String relPath, ZipArchiveEntry entry) {}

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
