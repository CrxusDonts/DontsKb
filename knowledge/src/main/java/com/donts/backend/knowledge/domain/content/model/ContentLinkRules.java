package com.donts.backend.knowledge.domain.content.model;

import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 正文链接与发布资料共用的安全目标规则，不访问网络。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class ContentLinkRules {
  public static boolean isSafeHref(String href) {
    if (href == null
        || href.isBlank()
        || href.length() > 2048
        || href.codePoints()
            .anyMatch(value -> Character.isWhitespace(value) || Character.isISOControl(value))
        || href.indexOf('\0') >= 0
        || !StandardCharsets.UTF_8.newEncoder().canEncode(href)) {
      return false;
    }
    if (href.matches(
        "/documents/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")) {
      return true;
    }
    URI target;
    try {
      target = new URI(href);
    } catch (URISyntaxException error) {
      return false;
    }
    String scheme = target.getScheme();
    if (scheme == null || target.getRawUserInfo() != null) {
      return false;
    }
    String normalized = scheme.toLowerCase(Locale.ROOT);
    if (normalized.equals("http") || normalized.equals("https")) {
      return !target.isOpaque() && target.getHost() != null && target.getPort() <= 65535;
    }
    if (normalized.equals("mailto")) {
      String address = target.getSchemeSpecificPart();
      return target.isOpaque()
          && address != null
          && !address.isBlank()
          && address.codePoints().noneMatch(Character::isISOControl);
    }
    return false;
  }
}
