package com.donts.backend.agent.domain.memory.service;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.regex.Pattern;

public final class PersonalMemoryPolicy {
  /**
   * 拒绝将凭据、签名链接或访问令牌保存为长期记忆的检测模式。
   */
  private static final Pattern SECRET =
      Pattern.compile(
          "(?i)(bearer\\s+|sk-[a-z0-9_-]+|(?:password|secret|token|api[ _-]?key)\\s*(?:[:=：]|\\bis\\b)|(?:密码|口令|验证码|密钥|令牌)\\s*(?:[=：:]|为|是)|-----BEGIN [A-Z ]*PRIVATE KEY-----|[?&](?:x-amz-|x-goog-|signature|sig=|token=|access_token=)|eyJ[a-zA-Z0-9_-]+\\.[a-zA-Z0-9_-]+\\.)");

  private PersonalMemoryPolicy() {}

  public static String content(String value) {
    // 先按 Unicode 码点限制规模并拒绝非法字符和凭据，再规范化用户确认的记忆正文。
    if (!accepts(value)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return value.strip();
  }

  public static boolean accepts(String value) {
    return isSafeText(value) && value.codePointCount(0, value.length()) <= 1024;
  }

  /**
   * 校验文本不含控制空字节、非法代理项与敏感凭据/签名链接（不限制单条记忆长度，供后台长消息清洗复用）。
   *
   * @param value 待检文本
   * @return 不含非法字符与敏感凭据时返回 {@code true}
   */
  public static boolean isSafeText(String value) {
    return value != null
        && !value.isBlank()
        && value.codePoints().noneMatch(c -> c == 0 || (c >= 0xD800 && c <= 0xDFFF))
        && !SECRET.matcher(value).find();
  }
}
