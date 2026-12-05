package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.asset.api.placement.PlacementPaths;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Locale;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.apache.commons.io.FilenameUtils;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.Strings;

/**
 * 工作区产物路径安全规范化、角色分类与文本/二进制探测规则协作者。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class WorkspaceOutputClassifier {
  /**
   * 单文件大小上限 6 MiB。
   */
  static final int MAX_FILE_BYTES = 6 * 1024 * 1024;

  /**
   * 沙箱默认工作区绝对路径前缀。
   */
  private static final String WORKSPACE_PREFIX = "/home/user/workspace/";

  /**
   * 扩展名常量：JSON。
   */
  private static final String EXT_JSON = "json";

  /**
   * 扩展名常量：YAML。
   */
  private static final String EXT_YAML = "yaml";

  /**
   * 自动识别为主要交付物的扩展名集合。
   */
  private static final Set<String> OUTPUT_EXTENSIONS =
      Set.of(
          "html",
          "htm",
          "png",
          "jpg",
          "jpeg",
          "webp",
          "gif",
          "svg",
          "csv",
          "tsv",
          "pdf",
          "xlsx",
          "docx",
          "pptx",
          "md",
          "markdown");

  /**
   * 自动识别为脚本或源码的扩展名集合。
   */
  private static final Set<String> SOURCE_EXTENSIONS =
      Set.of("py", "js", "cjs", "mjs", "ts", "sh", EXT_JSON, "yml", EXT_YAML, "txt", "sql", "css");

  /**
   * 可安全按 UTF-8 文本分页回读的文件扩展名集合。
   */
  private static final Set<String> TEXT_EXTENSIONS =
      Set.of(
          "html",
          "htm",
          "svg",
          "csv",
          "tsv",
          "md",
          "markdown",
          "py",
          "js",
          "cjs",
          "mjs",
          "ts",
          "sh",
          EXT_JSON,
          "yml",
          EXT_YAML,
          "txt",
          "sql",
          "css",
          "xml",
          "log");

  /**
   * 禁止采集的敏感路径段集合。
   */
  private static final Set<String> SECRET_SEGMENTS =
      Set.of(".ssh", ".aws", ".npmrc", "id_rsa", "id_ed25519", "agent-model.env");

  /**
   * 规范化沙箱工作区相对路径，拒绝穿越路径、只读输入/技能目录以及敏感凭据路径。
   *
   * @param raw 原始沙箱路径或相对路径
   * @return 校验通过的相对工作区路径
   */
  static String normalizeWorkspaceRelative(String raw) {
    if (StringUtils.isBlank(raw)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String stripped = Strings.CS.removeStart(raw, WORKSPACE_PREFIX);
    String path;
    try {
      path = PlacementPaths.path(stripped);
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (path.equals("inputs")
        || path.startsWith("inputs/")
        || path.equals("skills")
        || path.startsWith("skills/")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    for (String segment : path.split("/")) {
      String lower = segment.toLowerCase(Locale.ROOT);
      if (lower.startsWith(".env") || SECRET_SEGMENTS.contains(lower)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return path;
  }

  /**
   * 根据工作区相对路径判定自动扫描产物的角色（交付产物或脚本源码）；不识别时返回 null。
   *
   * @param relativePath 已规范化的工作区相对路径
   * @return 角色编码，无需采集时返回 null
   */
  static String classifyRole(String relativePath) {
    if (relativePath.startsWith("outputs/")) {
      return WorkspaceOutputs.ROLE_OUTPUT;
    }
    String ext = extensionOf(relativePath);
    if (ext.isEmpty()) {
      return null;
    }
    if (OUTPUT_EXTENSIONS.contains(ext)) {
      return WorkspaceOutputs.ROLE_OUTPUT;
    }
    if (SOURCE_EXTENSIONS.contains(ext)) {
      return WorkspaceOutputs.ROLE_SOURCE;
    }
    return null;
  }

  /**
   * 结合媒体类型、文件扩展名与头部字节探测判断产物是否可按 UTF-8 文本安全回读。
   *
   * @param output 产物元数据
   * @param bytes 产物原始字节
   * @return 属于可读文本产物时返回 true
   */
  static boolean isTextOutput(WorkspaceOutputView output, byte[] bytes) {
    String mime = output.contentType() == null ? "" : output.contentType().toLowerCase(Locale.ROOT);
    boolean mimeText =
        mime.startsWith("text/")
            || mime.contains(EXT_JSON)
            || mime.contains("xml")
            || mime.contains("javascript")
            || mime.contains(EXT_YAML);
    if (!mimeText) {
      String ext = extensionOf(output.relativePath());
      if (ext.isEmpty() || !TEXT_EXTENSIONS.contains(ext)) {
        return false;
      }
    }
    int probeLength = Math.min(bytes.length, 4096);
    for (int i = 0; i < probeLength; i++) {
      if (bytes[i] == 0) {
        return false;
      }
    }
    return true;
  }

  private static String extensionOf(String relativePath) {
    if (relativePath.startsWith(".") && relativePath.indexOf('/') < 0) {
      return "";
    }
    return FilenameUtils.getExtension(relativePath).toLowerCase(Locale.ROOT);
  }
}
