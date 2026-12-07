package com.donts.backend.blog.domain.share;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/** 文章私密链接分享的稳定路径、令牌规则与媒体键派生。 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class DocumentShareRules {
  /** 公开单篇分享页面路由前缀。 */
  public static final String SHARE_PATH_PREFIX = "/s/";

  /** 分享管理接口前缀。 */
  public static final String SHARE_API_PREFIX = "/api/v1/shares";

  /** 随机分享令牌原始熵字节数（256 bit）。 */
  public static final int TOKEN_BYTE_LENGTH = 32;

  /** 合法 URL 安全分享令牌格式（32~64 字符）。 */
  public static final Pattern TOKEN_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{32,64}$");

  /** 合法分享媒体键格式（32 位小写十六进制）。 */
  public static final Pattern MEDIA_KEY_PATTERN = Pattern.compile("^[0-9a-f]{32}$");

  /** 单个分享单页渲染缓存允许的最大 HTML UTF-8 字节数（1 MiB）。 */
  public static final int MAX_CACHE_HTML_BYTES = 1024 * 1024;

  /** 单篇分享最多放行的正文资源数量（与博客正文预算保持一致）。 */
  public static final int MAX_SHARE_RESOURCES = 100;

  /** 加密安全随机数源。 */
  private static final SecureRandom RANDOM = new SecureRandom();

  /** 媒体键截断字节长度（16 字节 = 32 位十六进制）。 */
  private static final int MEDIA_KEY_HEX_LENGTH = 32;

  /** 阅读时间按每分钟中文/混合字符数估算的基数。 */
  private static final int CHARS_PER_MINUTE = 300;

  /** 生成 256-bit 无填充 base64url 随机分享令牌。 */
  public static String generateToken() {
    byte[] bytes = new byte[TOKEN_BYTE_LENGTH];
    RANDOM.nextBytes(bytes);
    return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
  }

  /** 判断分享令牌是否符合格式约束。 */
  public static boolean isValidToken(String token) {
    return token != null && TOKEN_PATTERN.matcher(token).matches();
  }

  /** 判断分享媒体键是否符合格式约束。 */
  public static boolean isValidMediaKey(String mediaKey) {
    return mediaKey != null && MEDIA_KEY_PATTERN.matcher(mediaKey).matches();
  }

  /**
   * 为单次分享与指定附件派生确定性媒体键，避免泄露私有 assetId；重置 token 后所有旧媒体路径立即失效。
   *
   * @param shareId 分享记录主键
   * @param token 当前有效分享令牌
   * @param assetId 私有附件主键
   * @return 32 位小写十六进制媒体键
   */
  public static String mediaKey(String shareId, String token, String assetId) {
    if (shareId == null || token == null || assetId == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      byte[] hash =
          digest.digest((shareId + ":" + token + ":" + assetId).getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(hash).substring(0, MEDIA_KEY_HEX_LENGTH);
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException("SHA-256 unavailable", impossible);
    }
  }

  /** 根据正文纯文本长度估算至少 1 分钟的阅读时长。 */
  public static int readingMinutes(String plainText) {
    if (plainText == null || plainText.isBlank()) {
      return 1;
    }
    int count =
        plainText
            .replaceAll("\\s+", "")
            .codePointCount(0, plainText.replaceAll("\\s+", "").length());
    return Math.max(1, (count + CHARS_PER_MINUTE - 1) / CHARS_PER_MINUTE);
  }
}
