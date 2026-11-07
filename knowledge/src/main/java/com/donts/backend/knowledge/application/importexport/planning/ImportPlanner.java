package com.donts.backend.knowledge.application.importexport.planning;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.importexport.model.ExchangeLimits;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan.PlannedAsset;
import com.donts.backend.knowledge.domain.importexport.model.SourceFile;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 只规划用户实际上传的文件，按原生归档或普通文件的实际格式分派。
 */
@Component
@RequiredArgsConstructor
public class ImportPlanner {
  /**
   * Markdown转换的正式知识模块公开边界。
   */
  private final KnowledgeApi knowledge;

  public ImportPlan plan(List<SourceFile> source) {
    ImportSourceCollector.Input input = ImportSourceCollector.collect(source);
    if (input.entries().containsKey("manifest.json")) {
      return new NativeImportPlanner().plan(input.digest(), input.entries(), input.warnings());
    }
    return new FileImportPlanner(knowledge).plan(input.digest(), input.entries(), input.warnings());
  }

  static List<String> checkedTags(List<String> tags) {
    List<String> result = new ArrayList<>();
    Set<String> unique = new HashSet<>();
    for (String tag : tags) {
      if (tag == null) {
        throw ExchangeLimits.invalid();
      }
      String name = tag.strip();
      if (name.isEmpty()
          || name.codePointCount(0, name.length()) > 50
          || name.codePoints().anyMatch(Character::isISOControl)
          || !StandardCharsets.UTF_8.newEncoder().canEncode(name)
          || !unique.add(name.toLowerCase(Locale.ROOT))) {
        throw ExchangeLimits.invalid();
      }
      result.add(name);
    }
    return List.copyOf(result);
  }

  static void validateMetadata(String filename, String mime) {
    if (filename == null
        || filename.isBlank()
        || filename.codePointCount(0, filename.length()) > 255
        || filename.contains("/")
        || ExchangeLimits.path(filename).contains("/")
        || mime == null
        || mime.length() > 127
        || !mime.matches("[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*")) {
      throw ExchangeLimits.invalid();
    }
  }

  public static String mime(String path) {
    String extension = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
    return switch (extension) {
      case "png" -> "image/png";
      case "jpg", "jpeg" -> "image/jpeg";
      case "gif" -> "image/gif";
      case "webp" -> "image/webp";
      case "avif" -> "image/avif";
      case "html", "htm" -> "text/html";
      case "txt", "drawio" -> "text/plain";
      case "pdf" -> "application/pdf";
      case "svg" -> "image/svg+xml";
      case "json" -> "application/json";
      default -> "application/octet-stream";
    };
  }

  public static AssetView metadata(PlannedAsset asset) {
    return new AssetView(
        asset.id(),
        asset.filename(),
        asset.mimeType(),
        asset.bytes().length,
        sha256(asset.bytes()),
        Instant.EPOCH);
  }

  static String boundedTitle(String title) {
    String value = title.strip();
    if (value.codePointCount(0, value.length()) > 200) {
      value = value.substring(0, value.offsetByCodePoints(0, 200));
    }
    return checkedTitle(value);
  }

  static String checkedTitle(String title) {
    if (title == null
        || title.codePointCount(0, title.length()) > 200
        || !StandardCharsets.UTF_8.newEncoder().canEncode(title)
        || title.codePoints().anyMatch(Character::isISOControl)) {
      throw ExchangeLimits.invalid();
    }
    return title;
  }

  static MessageDigest sha() {
    try {
      return MessageDigest.getInstance("SHA-256");
    } catch (NoSuchAlgorithmException failure) {
      throw new IllegalStateException("JDK SHA-256 unavailable", failure);
    }
  }

  public static String sha256(byte[] bytes) {
    return HexFormat.of().formatHex(sha().digest(bytes));
  }
}
