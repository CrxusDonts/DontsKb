package com.donts.backend.asset.api.placement;

import com.donts.backend.common.validation.UuidValidator;
import java.text.Normalizer;
import java.util.Locale;

/** 位置值只依赖JDK，非法值在业务/存储边界统一映射。 */
public final class PlacementPaths {
  private PlacementPaths() {}

  public static String id(String value) {
    if (!UuidValidator.isCanonical(value) || !value.equals(value.toLowerCase(Locale.ROOT))) {
      throw new IllegalArgumentException("Invalid placement identity");
    }
    return value;
  }

  public static String path(String raw) {
    if (raw == null) {
      throw new IllegalArgumentException("Missing path");
    }
    String value = Normalizer.normalize(raw, Normalizer.Form.NFC);
    if (value.isBlank()
        || value.length() > 256
        || value.startsWith("/")
        || value.contains("\\")
        || value.contains(":")
        || value
            .codePoints()
            .anyMatch(c -> Character.isISOControl(c) || (c >= 0xD800 && c <= 0xDFFF))) {
      throw new IllegalArgumentException("Invalid relative path");
    }
    String[] parts = value.split("/", -1);
    if (parts.length > 8) {
      throw new IllegalArgumentException("Too many path segments");
    }
    for (String part : parts) {
      if (part.isEmpty() || part.equals(".") || part.equals("..")) {
        throw new IllegalArgumentException("Invalid path segment");
      }
    }
    return value;
  }
}
