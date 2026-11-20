package com.donts.backend.agent.application.sandbox.dto;

import com.donts.backend.asset.api.placement.PlacementPaths;
import java.text.Normalizer;
import java.util.Locale;
import java.util.Set;
import org.springframework.http.MediaType;

/**
 * 确定性的可读输入路径与媒体类型推导，防止路径穿越和敏感文件命名。
 */
public final class WorkspaceInputNaming {
  /** 禁止用作路径段名的敏感文件前缀或固定名。 */
  private static final Set<String> SECRET_NAMES =
      Set.of(".ssh", ".aws", ".npmrc", "id_rsa", "id_ed25519", "agent-model.env");

  private WorkspaceInputNaming() {}

  /** 计算本地上传资产在沙箱 inputs/files/ 下的可读唯一相对路径。 */
  public static String assetSandboxPath(String assetId, String rawFileName, Set<String> usedNames) {
    String fileName = safeFileName(rawFileName, "file", shortId(assetId), usedNames);
    return "inputs/files/" + fileName;
  }

  /** 计算挂载文档/收集材料在沙箱 inputs/ 下的可读唯一相对路径。 */
  public static String materialSandboxPath(
      String materialId,
      String documentId,
      String captureId,
      String rawTitle,
      Set<String> usedNames) {
    String folder = documentId != null ? "documents" : captureId != null ? "captures" : "materials";
    String ext = (documentId != null || captureId != null) ? ".md" : ".txt";
    String base = sanitizeStem(rawTitle, documentId != null ? "document" : "material", 64);
    String candidate = base + "-" + shortId(materialId) + ext;
    String unique = deduplicate(candidate, shortId(materialId), usedNames);
    return "inputs/" + folder + "/" + unique;
  }

  /** 计算文档内嵌图片在沙箱 inputs/ 下的可读路径。 */
  public static String documentImageSandboxPath(
      String materialSandboxPath, String assetId, String rawFileName, Set<String> usedNames) {
    String prefix =
        materialSandboxPath.endsWith(".md")
            ? materialSandboxPath.substring(0, materialSandboxPath.length() - 3)
            : materialSandboxPath;
    String fileName = safeFileName(rawFileName, "image.png", shortId(assetId), usedNames);
    return prefix + "_assets/" + fileName;
  }

  /** 清洗文件名：保留安全扩展名，去除路径符、控制符与敏感前缀，避免重名冲突。 */
  public static String safeFileName(
      String rawName, String fallback, String shortId, Set<String> usedNames) {
    String candidate = rawName == null || rawName.isBlank() ? fallback : rawName;
    candidate = Normalizer.normalize(candidate, Normalizer.Form.NFC);
    int slash = Math.max(candidate.lastIndexOf('/'), candidate.lastIndexOf('\\'));
    if (slash >= 0) {
      candidate = candidate.substring(slash + 1);
    }
    String stem = candidate;
    String ext = "";
    int dot = candidate.lastIndexOf('.');
    if (dot > 0 && dot < candidate.length() - 1) {
      String rawExt = candidate.substring(dot + 1).toLowerCase(Locale.ROOT);
      if (rawExt.matches("[a-z0-9]{1,12}")) {
        ext = "." + rawExt;
        stem = candidate.substring(0, dot);
      }
    }
    String safeStem = sanitizeStem(stem, "file", 80);
    String combined = safeStem + ext;
    String lower = combined.toLowerCase(Locale.ROOT);
    if (lower.startsWith(".env") || SECRET_NAMES.contains(lower)) {
      combined = "file-" + shortId + ext;
    }
    return deduplicate(combined, shortId, usedNames);
  }

  private static String sanitizeStem(String raw, String fallback, int maxLen) {
    if (raw == null || raw.isBlank()) {
      return fallback;
    }
    String normalized = Normalizer.normalize(raw, Normalizer.Form.NFC);
    StringBuilder out = new StringBuilder();
    normalized.codePoints().forEach(cp -> appendSanitized(out, cp));
    String value = out.toString().replaceAll("_+", "_").replaceAll("^\\.+|^_+|_+$", "");
    if (value.isBlank() || value.equals(".") || value.equals("..")) {
      return fallback;
    }
    if (value.length() > maxLen) {
      int end = maxLen;
      if (Character.isHighSurrogate(value.charAt(end - 1))) {
        end--;
      }
      value = value.substring(0, end);
    }
    return value;
  }

  private static void appendSanitized(StringBuilder out, int cp) {
    if (Character.isISOControl(cp) || (cp >= 0xD800 && cp <= 0xDFFF)) {
      return;
    }
    if (isUnsafePathChar(cp) || Character.isWhitespace(cp)) {
      out.append('_');
    } else {
      out.appendCodePoint(cp);
    }
  }

  private static boolean isUnsafePathChar(int cp) {
    return "/\\:*?\"<>|".indexOf(cp) >= 0;
  }

  private static String deduplicate(String name, String shortId, Set<String> usedNames) {
    String key = name.toLowerCase(Locale.ROOT);
    if (usedNames == null || usedNames.add(key)) {
      return PlacementPaths.path(name);
    }
    int dot = name.lastIndexOf('.');
    String base = dot > 0 ? name.substring(0, dot) : name;
    String ext = dot > 0 ? name.substring(dot) : "";
    String withId = base + "-" + shortId + ext;
    int counter = 2;
    while (!usedNames.add(withId.toLowerCase(Locale.ROOT))) {
      withId = base + "-" + shortId + "-" + (counter++) + ext;
    }
    return PlacementPaths.path(withId);
  }

  public static String shortId(String id) {
    if (id == null || id.isBlank()) {
      return "00000000";
    }
    String compact = id.replace("-", "");
    return compact.length() <= 8 ? compact : compact.substring(0, 8);
  }

  /** 根据文件名后缀推导展示与存储使用的安全媒体类型。 */
  public static String mediaType(String fileName) {
    if (fileName == null || !fileName.contains(".")) {
      return MediaType.APPLICATION_OCTET_STREAM_VALUE;
    }
    String ext = fileName.substring(fileName.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
    return switch (ext) {
      case "png" -> MediaType.IMAGE_PNG_VALUE;
      case "jpg", "jpeg" -> MediaType.IMAGE_JPEG_VALUE;
      case "gif" -> MediaType.IMAGE_GIF_VALUE;
      case "webp" -> "image/webp";
      case "svg" -> "image/svg+xml";
      case "html", "htm" -> MediaType.TEXT_HTML_VALUE;
      case "md", "markdown" -> "text/markdown";
      case "csv" -> "text/csv";
      case "tsv" -> "text/tab-separated-values";
      case "pdf" -> MediaType.APPLICATION_PDF_VALUE;
      case "json" -> MediaType.APPLICATION_JSON_VALUE;
      case "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      case "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      case "pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation";
      case "py", "js", "cjs", "mjs", "ts", "sh", "txt", "yml", "yaml", "sql", "xml", "css" ->
          MediaType.TEXT_PLAIN_VALUE;
      default -> MediaType.APPLICATION_OCTET_STREAM_VALUE;
    };
  }
}
