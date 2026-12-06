package com.donts.backend.agent.infrastructure.engine.context;

import com.google.common.base.Utf8;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.lang3.StringUtils;

/**
 * 产出时有界工具输出截断器。
 *
 * <p>在工具返回 {@code ToolResultBlock} 前按 UTF-8 码点边界执行确定性截断，避免事后原地篡改历史消息导致前缀缓存失效，
 * 同时保证绝不在多字节汉字或 4 字节 Emoji / UTF-16 代理对中间切断。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class BoundedToolOutput {
  /** 通用只读工具单次默认最大返回字节数（16 KiB UTF-8）。 */
  public static final int MAX_READ_BYTES = 16 * 1024;

  /** 材料与网页提取单页最大返回字节数（32 KiB UTF-8，减少长文串行翻页）。 */
  public static final int MAX_MATERIAL_READ_BYTES = 32 * 1024;

  /** 命令输出保留头部最大字节数（4 KiB UTF-8）。 */
  public static final int HEAD_BYTES = 4 * 1024;

  /** 命令输出保留尾部最大字节数（12 KiB UTF-8）。 */
  public static final int TAIL_BYTES = 12 * 1024;

  /** 单字节 ASCII 码点上界。 */
  private static final int UTF8_ONE_BYTE_MAX = 0x7F;

  /** 双字节 UTF-8 码点上界。 */
  private static final int UTF8_TWO_BYTE_MAX = 0x7FF;

  /** 三字节 UTF-8 码点上界。 */
  private static final int UTF8_THREE_BYTE_MAX = 0xFFFF;

  /**
   * 按默认 16 KiB UTF-8 上限从指定字符偏移处读取文本切片。
   *
   * @param text 原始文本，为空时返回空切片
   * @param offset 起始字符偏移（UTF-16 索引）
   * @return 码点安全且有界的文本切片
   */
  public static TextSlice readText(String text, int offset) {
    return readText(text, offset, MAX_READ_BYTES);
  }

  /**
   * 按指定 UTF-8 字节上限从指定字符偏移处读取码点安全的文本切片。
   *
   * @param text 原始文本，为空时返回空切片
   * @param offset 起始字符偏移（UTF-16 索引）
   * @param maxUtf8Bytes 允许返回的最大 UTF-8 字节数，必须大于 0
   * @return 码点安全且有界的文本切片
   */
  public static TextSlice readText(String text, int offset, int maxUtf8Bytes) {
    if (maxUtf8Bytes < 1) {
      throw new IllegalArgumentException("maxUtf8Bytes must be positive");
    }
    if (StringUtils.isEmpty(text)) {
      return new TextSlice("", false, 0, null);
    }
    int totalChars = text.length();
    int start = Math.clamp(offset, 0, totalChars);
    // 若调用方偏移恰好落在低代理项上，向后对齐到下一个完整码点。
    if (start > 0 && start < totalChars && Character.isLowSurrogate(text.charAt(start))) {
      start++;
    }
    int pos = start;
    int usedBytes = 0;
    while (pos < totalChars) {
      int codePoint = text.codePointAt(pos);
      int byteLen = utf8ByteLength(codePoint);
      if (usedBytes + byteLen > maxUtf8Bytes) {
        break;
      }
      usedBytes += byteLen;
      pos += Character.charCount(codePoint);
    }
    boolean truncated = pos < totalChars;
    String slice = start == 0 && !truncated ? text : text.substring(start, pos);
    Integer nextOffset = truncated ? pos : null;
    return new TextSlice(slice, truncated, totalChars, nextOffset);
  }

  /**
   * 对命令输出执行头 4 KiB + 尾 12 KiB 码点安全截断，兼顾前置上下文与末尾错误堆栈。
   *
   * @param text 原始命令输出文本
   * @return 未超限时原样返回，超限时返回头尾保留并附精确省略字节数提示的文本
   */
  public static String commandOutput(String text) {
    if (StringUtils.isEmpty(text)) {
      return "";
    }
    int totalBytes = Utf8.encodedLength(text);
    if (totalBytes <= HEAD_BYTES + TAIL_BYTES) {
      return text;
    }
    // 1. 从头按码点累加至不超过 HEAD_BYTES。
    int headEnd = 0;
    int headBytes = 0;
    while (headEnd < text.length()) {
      int codePoint = text.codePointAt(headEnd);
      int byteLen = utf8ByteLength(codePoint);
      if (headBytes + byteLen > HEAD_BYTES) {
        break;
      }
      headBytes += byteLen;
      headEnd += Character.charCount(codePoint);
    }
    // 2. 从尾按码点逆向累加至不超过 TAIL_BYTES，不与头部重叠。
    int tailStart = text.length();
    int tailBytes = 0;
    while (tailStart > headEnd) {
      int codePoint = text.codePointBefore(tailStart);
      int byteLen = utf8ByteLength(codePoint);
      if (tailBytes + byteLen > TAIL_BYTES) {
        break;
      }
      tailBytes += byteLen;
      tailStart -= Character.charCount(codePoint);
    }
    int omittedBytes = totalBytes - headBytes - tailBytes;
    if (omittedBytes <= 0) {
      return text;
    }
    return text.substring(0, headEnd)
        + "\n[已省略 "
        + omittedBytes
        + " 字节，完整输出可重定向到文件后用 read_file 分页查看]\n"
        + text.substring(tailStart);
  }

  private static int utf8ByteLength(int codePoint) {
    if (codePoint <= UTF8_ONE_BYTE_MAX) {
      return 1;
    }
    if (codePoint <= UTF8_TWO_BYTE_MAX) {
      return 2;
    }
    if (codePoint <= UTF8_THREE_BYTE_MAX) {
      return 3;
    }
    return 4;
  }

  /**
   * 产出时文本分页切片结果。
   *
   * @param text 本次返回的码点安全文本内容
   * @param truncated 后续是否仍有未返回正文
   * @param totalChars 原始全文字符长度（UTF-16 长度）
   * @param nextOffset 续读下一页的字符偏移；已到末尾时为 null
   */
  public record TextSlice(String text, boolean truncated, int totalChars, Integer nextOffset) {}
}
