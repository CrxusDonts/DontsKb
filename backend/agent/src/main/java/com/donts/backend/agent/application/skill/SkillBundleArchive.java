package com.donts.backend.agent.application.skill;

import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.attribute.FileTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipFile;
import org.apache.commons.compress.utils.SeekableInMemoryByteChannel;

/** 确定性 Agent Skill ZIP 归档编解码器（供 R2 bundle 存储与沙箱只读挂载共用）。 */
public final class SkillBundleArchive {
  /** 单技能打包 ZIP 压缩字节上限：6 MiB（对齐数据库 CHECK 与上传上限）。 */
  public static final int MAX_BUNDLE_ZIP_BYTES = 6 * 1024 * 1024;

  /** 对象存储中技能归档的统一文件名。 */
  public static final String BUNDLE_FILE_NAME = "bundle.zip";

  /** 对象存储中技能归档的统一 MIME 类型。 */
  public static final String BUNDLE_MEDIA_TYPE = "application/zip";

  /** 技能主文件名。 */
  private static final String SKILL_MD = "SKILL.md";

  /** 读入缓冲区大小。 */
  private static final int BUFFER_SIZE = 8192;

  private SkillBundleArchive() {}

  /** 将 SKILL.md 与规范化附带文件确定性打包为 ZIP 字节（条目有序、时间戳归零、校验压缩体积上限）。 */
  public static byte[] pack(String skillMd, List<AgentSkillFile> files) {
    if (skillMd == null || skillMd.isBlank() || skillMd.indexOf('\0') >= 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    byte[] skillMdBytes = skillMd.getBytes(StandardCharsets.UTF_8);
    if (skillMdBytes.length > SkillContentValidator.MAX_SINGLE_FILE_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    List<AgentSkillFile> safeFiles = files == null ? List.of() : files;
    if (safeFiles.size() > SkillContentValidator.MAX_ATTACHED_FILES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    Map<String, byte[]> sortedEntries = new TreeMap<>();
    sortedEntries.put(SKILL_MD, skillMdBytes);
    long totalBytes = skillMdBytes.length;

    List<AgentSkillFile> orderedFiles = new ArrayList<>(safeFiles);
    orderedFiles.sort(Comparator.comparing(AgentSkillFile::path));
    for (AgentSkillFile file : orderedFiles) {
      if (file == null || file.content() == null || file.content().indexOf('\0') >= 0) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      String path = SkillContentValidator.validateRelativePath(file.path());
      byte[] contentBytes = file.content().getBytes(StandardCharsets.UTF_8);
      if (contentBytes.length > SkillContentValidator.MAX_SINGLE_FILE_BYTES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      totalBytes += contentBytes.length;
      if (totalBytes > SkillContentValidator.MAX_TOTAL_BYTES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      if (sortedEntries.put(path, contentBytes) != null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }

    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(out, StandardCharsets.UTF_8)) {
      FileTime zeroTime = FileTime.fromMillis(0L);
      for (Map.Entry<String, byte[]> item : sortedEntries.entrySet()) {
        ZipEntry entry = new ZipEntry(item.getKey());
        entry.setLastModifiedTime(zeroTime);
        zip.putNextEntry(entry);
        zip.write(item.getValue());
        zip.closeEntry();
      }
    } catch (IOException failed) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    byte[] zipBytes = out.toByteArray();
    if (zipBytes.length == 0) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
    if (zipBytes.length > MAX_BUNDLE_ZIP_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return zipBytes;
  }

  /** 严格解包 ZIP 中的全部附带文件（跳过 SKILL.md），并按路径排序返回不可变列表。 */
  public static List<AgentSkillFile> unpackAttachedFiles(byte[] zipBytes) {
    if (zipBytes == null || zipBytes.length == 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (zipBytes.length > MAX_BUNDLE_ZIP_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    try (ZipFile zipFile =
        ZipFile.builder().setSeekableByteChannel(new SeekableInMemoryByteChannel(zipBytes)).get()) {
      int maxEntries = SkillContentValidator.MAX_ATTACHED_FILES + 1;
      int entryCount = 0;
      long totalBytes = 0L;
      Set<String> seenPaths = new HashSet<>();
      List<AgentSkillFile> files = new ArrayList<>();
      Enumeration<ZipArchiveEntry> entries = zipFile.getEntries();
      while (entries.hasMoreElements()) {
        ZipArchiveEntry entry = entries.nextElement();
        if (++entryCount > maxEntries) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
        if (entry.isUnixSymlink()) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        if (entry.isDirectory()) {
          continue;
        }
        String rawName = entry.getName();
        if (SKILL_MD.equals(rawName)) {
          if (!seenPaths.add(SKILL_MD)) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
          byte[] mdBytes = readBoundedEntry(zipFile, entry, totalBytes);
          totalBytes += mdBytes.length;
          continue;
        }
        String path = SkillContentValidator.validateRelativePath(rawName);
        if (!seenPaths.add(path)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        byte[] contentBytes = readBoundedEntry(zipFile, entry, totalBytes);
        totalBytes += contentBytes.length;
        String content = SkillContentValidator.decodeUtf8Strict(contentBytes);
        files.add(
            new AgentSkillFile(
                path, content, contentBytes.length, ContentDigests.sha256(contentBytes)));
      }
      files.sort(Comparator.comparing(AgentSkillFile::path));
      return List.copyOf(files);
    } catch (BusinessException expected) {
      throw expected;
    } catch (IOException | IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /** 按路径直接定位 ZIP 中的单个附带文件并严格解码 UTF-8，不解包无关条目。 */
  public static Optional<String> readAttachedFile(byte[] zipBytes, String relativePath) {
    if (zipBytes == null || zipBytes.length == 0) {
      return Optional.empty();
    }
    if (zipBytes.length > MAX_BUNDLE_ZIP_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    if (!SkillContentValidator.isAllowedRelativePath(relativePath)) {
      return Optional.empty();
    }
    String cleanPath = SkillContentValidator.validateRelativePath(relativePath);
    try (ZipFile zipFile =
        ZipFile.builder().setSeekableByteChannel(new SeekableInMemoryByteChannel(zipBytes)).get()) {
      ZipArchiveEntry entry = zipFile.getEntry(cleanPath);
      if (entry == null || entry.isDirectory() || entry.isUnixSymlink()) {
        return Optional.empty();
      }
      byte[] bytes = readBoundedEntry(zipFile, entry, 0L);
      return Optional.of(SkillContentValidator.decodeUtf8Strict(bytes));
    } catch (BusinessException expected) {
      throw expected;
    } catch (IOException | IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static byte[] readBoundedEntry(
      ZipFile zipFile, ZipArchiveEntry entry, long accumulatedBytes) throws IOException {
    try (InputStream input = zipFile.getInputStream(entry)) {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] buffer = new byte[BUFFER_SIZE];
      long entryBytes = 0L;
      int read;
      while ((read = input.read(buffer)) != -1) {
        entryBytes += read;
        if (entryBytes > SkillContentValidator.MAX_SINGLE_FILE_BYTES
            || accumulatedBytes + entryBytes > SkillContentValidator.MAX_TOTAL_BYTES) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
        out.write(buffer, 0, read);
      }
      return out.toByteArray();
    }
  }
}
