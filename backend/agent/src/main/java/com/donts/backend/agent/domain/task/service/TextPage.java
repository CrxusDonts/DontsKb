package com.donts.backend.agent.domain.task.service;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 返回给调用方的实际文本页。所有游标都是 UTF-16 偏移，已读证据只能根据本页登记。
 * @param text 当前页文本
 * @param nextOffset 下一页起点或正文末尾
 * @param hasMore 是否还有剩余正文
 */
public record TextPage(String text, int nextOffset, boolean hasMore) {
  /** 引用工具单页至少可容纳一个完整的 Unicode 码点。 */
  public static final int MIN_READ_BYTES = 4;

  /** 引用工具单页上限。 */
  public static final int MAX_READ_BYTES = 32 * 1024;

  /** 单字节 ASCII 码点上界。 */
  private static final int UTF8_ONE_BYTE_MAX = 0x7F;

  /** 双字节 UTF-8 码点上界。 */
  private static final int UTF8_TWO_BYTE_MAX = 0x7FF;

  /** 三字节 UTF-8 码点上界。 */
  private static final int UTF8_THREE_BYTE_MAX = 0xFFFF;

  /** 按 UTF-8 字节预算截取，不拆开码点。 */
  public static TextPage bytes(String body, int offset, int limit) {
    validate(body, offset, limit);
    int end = offset;
    int remaining = limit;
    while (end < body.length()) {
      int codePoint = body.codePointAt(end);
      remaining -= utf8ByteLength(codePoint);
      if (remaining < 0) {
        break;
      }
      end += Character.charCount(codePoint);
    }
    return new TextPage(body.substring(offset, end), end, end < body.length());
  }

  /** 首轮摘要、冻结材料的内部投影使用字符预算。 */
  public static TextPage chars(String body, int offset, int limit) {
    validate(body, offset, limit);
    int end = offset + Math.min(body.length() - offset, limit);
    if (end < body.length() && Character.isLowSurrogate(body.charAt(end))) {
      end--;
    }
    return new TextPage(body.substring(offset, end), end, end < body.length());
  }

  private static void validate(String body, int offset, int limit) {
    if (limit < 1
        || offset < 0
        || offset > body.length()
        || (offset < body.length() && Character.isLowSurrogate(body.charAt(offset)))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /** 单个 Unicode 码点占用的 UTF-8 字节数。 */
  public static int utf8ByteLength(int codePoint) {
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
}
