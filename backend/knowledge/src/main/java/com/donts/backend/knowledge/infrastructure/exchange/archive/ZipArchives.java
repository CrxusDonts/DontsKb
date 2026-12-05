package com.donts.backend.knowledge.infrastructure.exchange.archive;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.knowledge.domain.exchange.model.ExchangeLimits;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.zip.CRC32;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import lombok.RequiredArgsConstructor;
import org.apache.commons.compress.archivers.zip.ZipArchiveEntry;
import org.apache.commons.compress.archivers.zip.ZipArchiveOutputStream;
import org.apache.commons.compress.archivers.zip.ZipFile;
import org.apache.commons.compress.utils.SeekableInMemoryByteChannel;
import org.apache.commons.lang3.StringUtils;

/**
 * 使用成熟中央目录读取器；业务层额外验证路径、CRC和压缩预算。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class ZipArchives {
  public static Map<String, byte[]> read(byte[] bytes) {
    if (bytes.length > ExchangeLimits.INPUT_BYTES) {
      throw ExchangeLimits.tooLarge();
    }
    Map<String, byte[]> result = new LinkedHashMap<>();
    int total = 0;
    int count = 0;
    try (ZipFile archive =
        ZipFile.builder().setSeekableByteChannel(new SeekableInMemoryByteChannel(bytes)).get()) {
      Enumeration<ZipArchiveEntry> entries = archive.getEntries();
      while (entries.hasMoreElements()) {
        ZipArchiveEntry entry = entries.nextElement();
        if (++count > ExchangeLimits.ENTRIES) {
          throw ExchangeLimits.tooLarge();
        }
        String name = entry.getName();
        if (entry.isDirectory()) {
          name = StringUtils.removeEnd(name, "/");
        }
        String path = ExchangeLimits.path(name);
        if (result.containsKey(path)
            || entry.isUnixSymlink()
            || entry.getGeneralPurposeBit().usesEncryption()
            || !archive.canReadEntryData(entry)) {
          throw ExchangeLimits.invalid();
        }
        if (entry.isDirectory()) {
          result.put(path, null);
          continue;
        }
        byte[] content = readEntry(archive, entry, ExchangeLimits.INFLATED_BYTES - total);
        total = Math.addExact(total, content.length);
        result.put(path, content);
      }
    } catch (BusinessException failure) {
      throw failure;
    } catch (IOException | RuntimeException _) {
      throw ExchangeLimits.invalid();
    }
    result.values().removeIf(Objects::isNull);
    if (result.isEmpty()) {
      throw ExchangeLimits.invalid();
    }
    return result;
  }

  /**
   * 在整包剩余预算内读取单个文件，并验证中央目录长度和CRC，防止压缩炸弹与损坏内容。
   */
  private static byte[] readEntry(ZipFile archive, ZipArchiveEntry entry, int remaining)
      throws IOException {
    if (entry.getSize() < 0 || entry.getSize() > remaining) {
      throw ExchangeLimits.tooLarge();
    }
    ByteArrayOutputStream output = new ByteArrayOutputStream();
    CRC32 crc = new CRC32();
    try (InputStream input = archive.getInputStream(entry)) {
      byte[] buffer = new byte[8192];
      int read;
      while ((read = input.read(buffer)) != -1) {
        if (read > remaining - output.size()) {
          throw ExchangeLimits.tooLarge();
        }
        output.write(buffer, 0, read);
        crc.update(buffer, 0, read);
      }
    }
    if (output.size() != entry.getSize() || crc.getValue() != entry.getCrc()) {
      throw ExchangeLimits.invalid();
    }
    return output.toByteArray();
  }

  public static byte[] write(Map<String, byte[]> files) {
    if (files.isEmpty() || files.size() > ExchangeLimits.ENTRIES) {
      throw ExchangeLimits.tooLarge();
    }
    ByteArrayOutputStream output = new ByteArrayOutputStream();
    int inflated = 0;
    try (ZipArchiveOutputStream zip = new ZipArchiveOutputStream(new BoundedOutput(output))) {
      zip.setEncoding("UTF-8");
      for (Map.Entry<String, byte[]> entry : files.entrySet()) {
        String path = ExchangeLimits.path(entry.getKey());
        inflated = Math.addExact(inflated, entry.getValue().length);
        if (inflated > ExchangeLimits.ARCHIVE_BYTES) {
          throw ExchangeLimits.tooLarge();
        }
        ZipArchiveEntry item = new ZipArchiveEntry(path);
        item.setTime(0);
        zip.putArchiveEntry(item);
        zip.write(entry.getValue());
        zip.closeArchiveEntry();
      }
      zip.finish();
    } catch (IOException _) {
      throw ExchangeLimits.invalid();
    }
    return output.toByteArray();
  }

  /**
   * 输出限额覆盖ZIP目录和头部，而不仅是原文件之和。
   */
  @RequiredArgsConstructor
  private static final class BoundedOutput extends OutputStream {
    /**
     * 当前内存输出，所有写入先检查最大字节数。
     */
    private final ByteArrayOutputStream output;

    @Override
    public void write(int value) {
      if (output.size() >= ExchangeLimits.ARCHIVE_BYTES) {
        throw ExchangeLimits.tooLarge();
      }
      output.write(value);
    }

    @Override
    public void write(byte[] bytes, int offset, int length) {
      if (length > ExchangeLimits.ARCHIVE_BYTES - output.size()) {
        throw ExchangeLimits.tooLarge();
      }
      output.write(bytes, offset, length);
    }
  }
}
