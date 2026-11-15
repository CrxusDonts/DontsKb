package com.donts.backend.knowledge.domain.importexport.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.UUID;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 离线文件边界；不从路径读取本机文件，也不联网补齐资源。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class ExchangeLimits {
  /**
   * HTTP导入原始文件累计预算，为8MiB请求预留multipart头部空间。
   */
  public static final int INPUT_BYTES = 6 * 1024 * 1024;

  /**
   * 导出原始内容累计量与最终ZIP的最大字节数，不受上传请求上限影响。
   */
  public static final int ARCHIVE_BYTES = 20 * 1024 * 1024;

  /**
   * ZIP解压后的累计最大字节数。
   */
  public static final int INFLATED_BYTES = 64 * 1024 * 1024;

  /**
   * 单份Markdown/HTML源码的最大字节数；转换仍服从正文预算。
   */
  public static final int TEXT_BYTES = 8 * 1024 * 1024;

  /**
   * 一批最大页面或唯一资源数量。
   */
  public static final int ITEMS = 100;

  /**
   * ZIP包含目录在内的最大条目数量。
   */
  public static final int ENTRIES = 300;

  public static String path(String input) {
    if (input == null || input.isEmpty() || input.length() > 1024) {
      throw invalid();
    }
    String normalized = Normalizer.normalize(input, Normalizer.Form.NFC);
    if (normalized.startsWith("/")
        || normalized.contains("\\")
        || normalized.matches("^[A-Za-z]:.*")) {
      throw invalid();
    }
    for (String segment : normalized.split("/", -1)) {
      if (segment.isEmpty() || segment.equals(".") || segment.equals("..")) {
        throw invalid();
      }
      for (int i = 0; i < segment.length(); i++) {
        if (Character.isISOControl(segment.charAt(i))
            || Character.isSurrogate(segment.charAt(i))
                && (i + 1 >= segment.length()
                    || !Character.isSurrogatePair(segment.charAt(i), segment.charAt(++i)))) {
          throw invalid();
        }
      }
    }
    return normalized;
  }

  public static String utf8(byte[] bytes) {
    return decode(bytes, TEXT_BYTES);
  }

  public static String decode(byte[] bytes, int maximum) {
    if (bytes.length > maximum) {
      throw tooLarge();
    }
    try {
      return StandardCharsets.UTF_8
          .newDecoder()
          .onMalformedInput(CodingErrorAction.REPORT)
          .onUnmappableCharacter(CodingErrorAction.REPORT)
          .decode(ByteBuffer.wrap(bytes))
          .toString();
    } catch (CharacterCodingException failure) {
      throw invalid();
    }
  }

  public static String uuid(String input) {
    try {
      if (input == null || !UUID.fromString(input).toString().equalsIgnoreCase(input)) {
        throw invalid();
      }
      return input;
    } catch (IllegalArgumentException failure) {
      throw invalid();
    }
  }

  public static BusinessException invalid() {
    return new BusinessException(ErrorCode.INVALID_INPUT);
  }

  public static BusinessException tooLarge() {
    return new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
  }
}
