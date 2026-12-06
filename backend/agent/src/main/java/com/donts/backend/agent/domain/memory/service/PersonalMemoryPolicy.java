package com.donts.backend.agent.domain.memory.service;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.security.SecretRedactor;

/** 长期个人记忆正文校验策略：限制码点长度并拒绝非法字符与敏感凭据。 */
public final class PersonalMemoryPolicy {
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
        && !SecretRedactor.containsSecret(value);
  }
}
