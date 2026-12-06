package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.agent.infrastructure.engine.context.ImageDownscaler;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMediaTypes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedNode;
import io.agentscope.core.message.Base64Source;
import io.agentscope.core.message.ImageBlock;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CancellationException;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.io.FilenameUtils;
import org.apache.commons.lang3.StringUtils;

/**
 * 负责 {@code read_doc} 在 {@code mode=block} 下加载 4 类资产关联块（{@code htmlEmbed}、{@code diagram}、
 * {@code attachment}、{@code assetImage}）的归属校验、源码分页与多模态图片缩放。
 */
@Slf4j
final class DocumentBlockAssetReader {
  /** 文本源码类资产允许内联读取的最大字节数（2 MiB）。 */
  static final long MAX_TEXT_ASSET_BYTES = 2L * 1024 * 1024;

  /** 图片类资产允许下载并缩放的最大字节数（20 MiB）。 */
  static final long MAX_IMAGE_ASSET_BYTES = 20L * 1024 * 1024;

  /** JVM 无法重编码的格式直接透传给视觉模型时的体积上限（2 MiB）。 */
  private static final int MAX_RAW_IMAGE_FALLBACK_BYTES = 2 * 1024 * 1024;

  /** 字段常量：资产源码分页文本。 */
  private static final String FIELD_SOURCE = "source";

  /** 字段常量：资产源码内容类型。 */
  private static final String FIELD_SOURCE_CONTENT_TYPE = "sourceContentType";

  /** 字段常量：资产源码总字符数（UTF-16）。 */
  private static final String FIELD_SOURCE_TOTAL_CHARS = "sourceTotalChars";

  /** 字段常量：资产源码是否仍有后续分页。 */
  private static final String FIELD_SOURCE_TRUNCATED = "sourceTruncated";

  /** 字段常量：资产源码下一页偏移。 */
  private static final String FIELD_SOURCE_NEXT_OFFSET = "sourceNextOffset";

  /** 字段常量：资产降级提示说明。 */
  private static final String FIELD_ASSET_NOTE = "assetNote";

  /** 字段常量：资产加载失败原因。 */
  private static final String FIELD_ASSET_ERROR = "assetError";

  /** 字段常量：资产标识。 */
  private static final String FIELD_ASSET_ID = "assetId";

  /** 字段常量：附件或图片文件名。 */
  private static final String FIELD_FILENAME = "filename";

  /** 字段常量：附件或图片 MIME 类型。 */
  private static final String FIELD_MIME_TYPE = "mimeType";

  /** 字段常量：附件或图片原始字节数。 */
  private static final String FIELD_SIZE = "size";

  /** 字段常量：图片替代文本。 */
  private static final String FIELD_ALT = "alt";

  /** 字段常量：附件是否为二进制不可直接按文本预览。 */
  private static final String FIELD_BINARY = "binary";

  /** 字段常量：附件省略内联文本的原因说明。 */
  private static final String FIELD_SOURCE_OMITTED_REASON = "sourceOmittedReason";

  /** 字段常量：是否已附带多模态图片块。 */
  private static final String FIELD_IMAGE_ATTACHED = "imageAttached";

  /** 字段常量：附带图片的编码媒体类型。 */
  private static final String FIELD_IMAGE_MEDIA_TYPE = "imageMediaType";

  /** 字段常量：附带图片压缩后的字节数。 */
  private static final String FIELD_IMAGE_BYTES = "imageBytes";

  /** 字段常量：附带图片缩放后的像素宽度。 */
  private static final String FIELD_IMAGE_WIDTH = "imageWidth";

  /** 字段常量：附带图片缩放后的像素高度。 */
  private static final String FIELD_IMAGE_HEIGHT = "imageHeight";

  /** 文本 MIME 前缀。 */
  private static final String MIME_TEXT_PREFIX = "text/";

  /** 通用二进制流 MIME 类型（允许结合文件扩展名做文本类型回退判断）。 */
  private static final String MIME_OCTET_STREAM = "application/octet-stream";

  /** 图表资产缺少显式 MIME 时的默认内容类型。 */
  private static final String MIME_DEFAULT_DIAGRAM = "application/xml";

  /** JSON 结构化 MIME 后缀。 */
  private static final String SUFFIX_JSON = "+json";

  /** XML 结构化 MIME 后缀。 */
  private static final String SUFFIX_XML = "+xml";

  /** 允许在 JVM ImageIO 无法解码时直接透传的现代图片 MIME 类型（如 WebP / AVIF）。 */
  private static final Set<String> RAW_PASSTHROUGH_IMAGE_MIMES = Set.of("image/webp", "image/avif");

  /** 允许作为 UTF-8 文本内联预览的非 {@code text/*} 媒体类型白名单。 */
  private static final Set<String> TEXT_READABLE_MIMES =
      Set.of(
          "application/json",
          "application/xml",
          "application/xhtml+xml",
          "application/yaml",
          "application/x-yaml",
          "application/javascript",
          "application/x-javascript",
          "application/typescript",
          "application/sql",
          "application/csv",
          "application/toml",
          "application/vnd.jgraph.mxfile",
          "image/svg+xml");

  /** 当附件 MIME 为空或为 {@code application/octet-stream} 时允许识别为文本的扩展名白名单。 */
  private static final Set<String> TEXT_READABLE_EXTENSIONS =
      Set.of(
          "txt",
          "md",
          "markdown",
          "json",
          "xml",
          "html",
          "htm",
          "css",
          "js",
          "mjs",
          "cjs",
          "ts",
          "tsx",
          "jsx",
          "yml",
          "yaml",
          "toml",
          "csv",
          "tsv",
          "sql",
          "svg",
          "java",
          "py",
          "go",
          "rs",
          "sh",
          "bash",
          "zsh",
          "c",
          "cpp",
          "h",
          "hpp",
          "kt",
          "swift",
          "rb",
          "php",
          "ini",
          "cfg",
          "conf",
          "properties",
          "log",
          "drawio",
          "mermaid",
          "mmd");

  private DocumentBlockAssetReader() {}

  /**
   * 判断该块在 {@code mode=block} 下是否将 {@code offset} 用于外置资产源码分页（而非块元数据 JSON）。
   *
   * @param target 目标编辑器节点
   * @return 资产叶节点返回 {@code true}，普通结构或文本块返回 {@code false}
   */
  static boolean usesOffsetForAssetSource(EditorNode target) {
    if (target instanceof HtmlEmbedNode
        || target instanceof AttachmentNode
        || target instanceof AssetImageNode) {
      return true;
    }
    return target instanceof DiagramNode diagram
        && StringUtils.isNotBlank(diagram.attributes().sourceAssetId().value());
  }

  /**
   * 按块类型与当前账号归属读取关联资产内容；非资产节点直接返回空载荷，资产异常时优雅降级不抛未捕获异常。
   *
   * @param assets 私有附件读取入口，可为空
   * @param ownerId 当前租约可信归属账号 ID
   * @param target 目标编辑器节点
   * @param offset UTF-16 字符分页偏移
   * @param visionSupported 当前会话模型是否支持多模态视觉输入
   * @return 合并到块响应中的扩展字段与可选视觉图片块
   */
  static BlockAssetPayload read(
      AssetApi assets, String ownerId, EditorNode target, int offset, boolean visionSupported) {
    if (target instanceof HtmlEmbedNode html) {
      return readHtmlEmbed(assets, ownerId, html, offset);
    }
    if (target instanceof DiagramNode diagram) {
      return readDiagram(assets, ownerId, diagram, offset);
    }
    if (target instanceof AttachmentNode attachment) {
      return readAttachment(assets, ownerId, attachment, offset);
    }
    if (target instanceof AssetImageNode image) {
      return readAssetImage(assets, ownerId, image, visionSupported);
    }
    return BlockAssetPayload.EMPTY;
  }

  private static BlockAssetPayload readHtmlEmbed(
      AssetApi assets, String ownerId, HtmlEmbedNode html, int offset) {
    Map<String, Object> fields = new LinkedHashMap<>();
    HtmlEmbedAttributes attrs = html.attributes();
    String assetId = StringUtils.stripToNull(attrs.assetId().value());
    Long declaredSize = attrs.size().value();
    if (assetId == null) {
      fields.put(FIELD_ASSET_ERROR, "HTML 嵌入块缺少有效的 assetId。");
      return new BlockAssetPayload(fields, null);
    }
    if (declaredSize != null && declaredSize > MAX_TEXT_ASSET_BYTES) {
      fields.put(FIELD_ASSET_NOTE, "HTML 源码体积（" + declaredSize + " 字节）超过 2 MiB 内联读取上限，仅返回块元数据。");
      return new BlockAssetPayload(fields, null);
    }
    loadTextSource(assets, ownerId, assetId, EditorMediaTypes.HTML_MIME_TYPE, offset, fields);
    return new BlockAssetPayload(fields, null);
  }

  private static BlockAssetPayload readDiagram(
      AssetApi assets, String ownerId, DiagramNode diagram, int offset) {
    Map<String, Object> fields = new LinkedHashMap<>();
    String sourceAssetId = StringUtils.stripToNull(diagram.attributes().sourceAssetId().value());
    if (sourceAssetId == null) {
      fields.put(FIELD_ASSET_NOTE, "图表块尚未绑定外部源文件资产。");
      return new BlockAssetPayload(fields, null);
    }
    loadTextSource(assets, ownerId, sourceAssetId, MIME_DEFAULT_DIAGRAM, offset, fields);
    return new BlockAssetPayload(fields, null);
  }

  private static BlockAssetPayload readAttachment(
      AssetApi assets, String ownerId, AttachmentNode attachment, int offset) {
    Map<String, Object> fields = new LinkedHashMap<>();
    AttachmentAttributes attrs = attachment.attributes();
    String assetId = StringUtils.stripToNull(attrs.assetId().value());
    String filename = StringUtils.stripToNull(attrs.filename().value());
    String mimeType = StringUtils.stripToNull(attrs.mimeType().value());
    Long declaredSize = attrs.size().value();
    putIfNotBlank(fields, FIELD_ASSET_ID, assetId);
    putIfNotBlank(fields, FIELD_FILENAME, filename);
    putIfNotBlank(fields, FIELD_MIME_TYPE, mimeType);
    if (declaredSize != null) {
      fields.put(FIELD_SIZE, declaredSize);
    }
    // 1. 先按 MIME 与扩展名过滤二进制附件，避免将大体积二进制文件读入内存。
    if (!isTextReadable(mimeType, filename)) {
      fields.put(FIELD_BINARY, true);
      fields.put(FIELD_SOURCE_OMITTED_REASON, "附件为二进制类型，不支持内联文本预览。");
      return new BlockAssetPayload(fields, null);
    }
    if (declaredSize != null && declaredSize > MAX_TEXT_ASSET_BYTES) {
      fields.put(FIELD_BINARY, false);
      fields.put(FIELD_SOURCE_OMITTED_REASON, "附件体积（" + declaredSize + " 字节）超过 2 MiB 文本内联预览上限。");
      return new BlockAssetPayload(fields, null);
    }
    if (assetId == null) {
      fields.put(FIELD_ASSET_ERROR, "附件块缺少有效的 assetId。");
      return new BlockAssetPayload(fields, null);
    }
    // 2. 文本附件校验归属后按严格 UTF-8 解码并分页，非有效 UTF-8 时安全回退为二进制提示。
    AssetBytesResult loaded = loadOwnedBytes(assets, ownerId, assetId, MAX_TEXT_ASSET_BYTES);
    if (!applyBytesErrorOrNote(loaded, fields)) {
      return new BlockAssetPayload(fields, null);
    }
    try {
      String text = decodeUtf8(loaded.bytes());
      String effectiveType =
          StringUtils.defaultIfBlank(loaded.contentType(), StringUtils.defaultString(mimeType));
      fields.put(FIELD_BINARY, false);
      fillTextSourceFields(fields, text, effectiveType, offset);
    } catch (CharacterCodingException invalidUtf8) {
      fields.put(FIELD_BINARY, true);
      fields.put(FIELD_SOURCE_OMITTED_REASON, "附件字节不是有效 UTF-8 文本，无法内联预览。");
    }
    return new BlockAssetPayload(fields, null);
  }

  private static BlockAssetPayload readAssetImage(
      AssetApi assets, String ownerId, AssetImageNode image, boolean visionSupported) {
    Map<String, Object> fields = new LinkedHashMap<>();
    AssetImageAttributes attrs = image.attributes();
    String assetId = StringUtils.stripToNull(attrs.assetId().value());
    String filename = StringUtils.stripToNull(attrs.filename().value());
    String mimeType = StringUtils.stripToNull(attrs.mimeType().value());
    String alt = StringUtils.stripToNull(attrs.alt().value());
    Long declaredSize = attrs.size().value();
    putIfNotBlank(fields, FIELD_ASSET_ID, assetId);
    putIfNotBlank(fields, FIELD_FILENAME, filename);
    putIfNotBlank(fields, FIELD_MIME_TYPE, mimeType);
    putIfNotBlank(fields, FIELD_ALT, alt);
    if (declaredSize != null) {
      fields.put(FIELD_SIZE, declaredSize);
    }
    // 1. 当前模型不支持视觉输入或缺少资产服务时仅返回完整元数据，不下载原始图片字节。
    if (!visionSupported) {
      fields.put(FIELD_IMAGE_ATTACHED, false);
      fields.put(FIELD_ASSET_NOTE, "当前模型不支持视觉输入，仅返回图片元数据。");
      return new BlockAssetPayload(fields, null);
    }
    if (assetId == null) {
      fields.put(FIELD_IMAGE_ATTACHED, false);
      fields.put(FIELD_ASSET_ERROR, "图片块缺少有效的 assetId。");
      return new BlockAssetPayload(fields, null);
    }
    if (declaredSize != null && declaredSize > MAX_IMAGE_ASSET_BYTES) {
      fields.put(FIELD_IMAGE_ATTACHED, false);
      fields.put(FIELD_ASSET_NOTE, "图片体积超过 20 MiB 加载上限，仅返回图片元数据。");
      return new BlockAssetPayload(fields, null);
    }
    // 2. 校验归属并读取原始图片，通过 ImageDownscaler 压缩后附带多模态 ImageBlock。
    AssetBytesResult loaded = loadOwnedBytes(assets, ownerId, assetId, MAX_IMAGE_ASSET_BYTES);
    if (!applyBytesErrorOrNote(loaded, fields)) {
      fields.put(FIELD_IMAGE_ATTACHED, false);
      return new BlockAssetPayload(fields, null);
    }
    String effectiveMime = StringUtils.defaultIfBlank(loaded.contentType(), mimeType);
    return buildImagePayload(fields, loaded.bytes(), effectiveMime);
  }

  private static BlockAssetPayload buildImagePayload(
      Map<String, Object> fields, byte[] rawBytes, String effectiveMime) {
    try {
      ImageDownscaler.ScaledImage scaled = ImageDownscaler.downscale(rawBytes, effectiveMime);
      if (scaled.width() == 0) {
        String normalizedMime = normalizeMime(scaled.mediaType());
        if (!RAW_PASSTHROUGH_IMAGE_MIMES.contains(normalizedMime)) {
          fields.put(FIELD_IMAGE_ATTACHED, false);
          fields.put(FIELD_ASSET_ERROR, "图片字节无法解码，仅返回图片元数据。");
          return new BlockAssetPayload(fields, null);
        }
        if (scaled.bytes().length > MAX_RAW_IMAGE_FALLBACK_BYTES) {
          fields.put(FIELD_IMAGE_ATTACHED, false);
          fields.put(FIELD_ASSET_NOTE, "图片格式无法重编码且原始体积超过 2 MiB，仅返回图片元数据。");
          return new BlockAssetPayload(fields, null);
        }
      }
      String encoded = Base64.getEncoder().encodeToString(scaled.bytes());
      Base64Source source = new Base64Source(scaled.mediaType(), encoded);
      ImageBlock imageBlock = new ImageBlock(source);
      fields.put(FIELD_IMAGE_ATTACHED, true);
      fields.put(FIELD_IMAGE_MEDIA_TYPE, scaled.mediaType());
      fields.put(FIELD_IMAGE_BYTES, scaled.bytes().length);
      if (scaled.width() > 0 && scaled.height() > 0) {
        fields.put(FIELD_IMAGE_WIDTH, scaled.width());
        fields.put(FIELD_IMAGE_HEIGHT, scaled.height());
      }
      return new BlockAssetPayload(fields, imageBlock);
    } catch (RuntimeException decodeFailure) {
      log.warn(
          "Failed to downscale assetImage for read_doc: cause={}",
          decodeFailure.getClass().getSimpleName());
      fields.put(FIELD_IMAGE_ATTACHED, false);
      fields.put(FIELD_ASSET_ERROR, "图片解码或压缩失败，仅返回图片元数据。");
      return new BlockAssetPayload(fields, null);
    }
  }

  private static void loadTextSource(
      AssetApi assets,
      String ownerId,
      String assetId,
      String defaultContentType,
      int offset,
      Map<String, Object> fields) {
    AssetBytesResult loaded = loadOwnedBytes(assets, ownerId, assetId, MAX_TEXT_ASSET_BYTES);
    if (!applyBytesErrorOrNote(loaded, fields)) {
      return;
    }
    try {
      String text = decodeUtf8(loaded.bytes());
      String effectiveType = StringUtils.defaultIfBlank(loaded.contentType(), defaultContentType);
      fillTextSourceFields(fields, text, effectiveType, offset);
    } catch (CharacterCodingException invalidUtf8) {
      fields.put(FIELD_ASSET_ERROR, "资产字节不是有效 UTF-8 文本，仅返回块元数据。");
    }
  }

  private static void fillTextSourceFields(
      Map<String, Object> fields, String text, String contentType, int offset) {
    BoundedToolOutput.TextSlice slice = BoundedToolOutput.readText(text, offset);
    fields.put(FIELD_SOURCE, slice.text());
    putIfNotBlank(fields, FIELD_SOURCE_CONTENT_TYPE, contentType);
    fields.put(FIELD_SOURCE_TOTAL_CHARS, slice.totalChars());
    fields.put(FIELD_SOURCE_TRUNCATED, slice.truncated());
    if (slice.nextOffset() != null) {
      fields.put(FIELD_SOURCE_NEXT_OFFSET, slice.nextOffset());
    }
  }

  private static AssetBytesResult loadOwnedBytes(
      AssetApi assets, String ownerId, String assetId, long maxBytes) {
    if (assets == null) {
      return new AssetBytesResult(null, null, "私有附件服务当前不可用，暂无法加载关联资产内容。", null);
    }
    try {
      // 1. 先检查归属与元数据体积，超限时避免将大对象拉入堆内存。
      AssetApi.AssetView meta = assets.get(ownerId, assetId);
      if (meta != null && meta.size() > maxBytes) {
        return new AssetBytesResult(
            null, meta.contentType(), oversizedNote(meta.size(), maxBytes), null);
      }
      // 2. 下载校验过归属与 SHA-256 完整性的原始字节，再次核对体积上限。
      AssetApi.AssetDownload download = assets.read(ownerId, assetId);
      if (download == null || download.bytes() == null) {
        return new AssetBytesResult(null, null, null, "资产内容不可读：" + assetId);
      }
      byte[] bytes = download.bytes();
      String contentType = resolveContentType(download.metadata(), meta);
      if (bytes.length > maxBytes) {
        return new AssetBytesResult(null, contentType, oversizedNote(bytes.length, maxBytes), null);
      }
      return new AssetBytesResult(bytes, contentType, null, null);
    } catch (CancellationException cancelled) {
      throw cancelled;
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.NOT_FOUND) {
        return new AssetBytesResult(null, null, null, "资产不存在或无权访问：" + assetId);
      }
      String msg = "读取资产失败（" + failure.getCode().getCode() + "）：" + assetId;
      return new AssetBytesResult(null, null, null, msg);
    } catch (RuntimeException failure) {
      log.warn(
          "Failed to load asset for read_doc block: assetId={}, cause={}",
          assetId,
          failure.getClass().getSimpleName());
      return new AssetBytesResult(null, null, null, "读取资产时发生异常，仅返回块元数据。");
    }
  }

  private static String oversizedNote(long actualBytes, long maxBytes) {
    return "资产体积（" + actualBytes + " 字节）超过单次读取上限（" + maxBytes + " 字节），已省略内联加载。";
  }

  private static String resolveContentType(
      AssetApi.AssetView downloadMeta, AssetApi.AssetView lookupMeta) {
    String fromDownload =
        downloadMeta == null ? null : StringUtils.stripToNull(downloadMeta.contentType());
    if (fromDownload != null) {
      return fromDownload;
    }
    return lookupMeta == null ? null : StringUtils.stripToNull(lookupMeta.contentType());
  }

  private static boolean applyBytesErrorOrNote(
      AssetBytesResult loaded, Map<String, Object> fields) {
    if (loaded.error() != null) {
      fields.put(FIELD_ASSET_ERROR, loaded.error());
      return false;
    }
    if (loaded.note() != null) {
      fields.put(FIELD_ASSET_NOTE, loaded.note());
      return false;
    }
    return loaded.bytes() != null;
  }

  static boolean isTextReadable(String rawMime, String filename) {
    String normalized = normalizeMime(rawMime);
    if (normalized.startsWith(MIME_TEXT_PREFIX)
        || TEXT_READABLE_MIMES.contains(normalized)
        || normalized.endsWith(SUFFIX_JSON)
        || normalized.endsWith(SUFFIX_XML)) {
      return true;
    }
    if (!normalized.isEmpty() && !MIME_OCTET_STREAM.equals(normalized)) {
      return false;
    }
    if (StringUtils.isBlank(filename)) {
      return false;
    }
    String ext = FilenameUtils.getExtension(filename).toLowerCase(Locale.ROOT);
    return TEXT_READABLE_EXTENSIONS.contains(ext);
  }

  private static String normalizeMime(String rawMime) {
    if (StringUtils.isBlank(rawMime)) {
      return "";
    }
    return StringUtils.substringBefore(rawMime, ";").strip().toLowerCase(Locale.ROOT);
  }

  private static String decodeUtf8(byte[] bytes) throws CharacterCodingException {
    CharsetDecoder decoder =
        StandardCharsets.UTF_8
            .newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT);
    return decoder.decode(ByteBuffer.wrap(bytes)).toString();
  }

  private static void putIfNotBlank(Map<String, Object> target, String key, String value) {
    if (StringUtils.isNotBlank(value)) {
      target.put(key, value);
    }
  }

  /**
   * 单块关联资产的读取结果。
   *
   * @param fields 合并到 {@code read_doc} 文本 JSON 载荷中的资产字段
   * @param imageBlock 可选附带的多模态压缩图片块
   */
  record BlockAssetPayload(Map<String, Object> fields, ImageBlock imageBlock) {
    /** 非资产块使用的空载荷常量。 */
    static final BlockAssetPayload EMPTY = new BlockAssetPayload(Map.of(), null);
  }

  /**
   * 归属校验后下载资产字节的内部中间结果。
   *
   * @param bytes 原始字节数组，读取成功时非空
   * @param contentType 解析后的资产 MIME 类型，可为空
   * @param note 非致命降级提示（如服务未启用或体积超限）
   * @param error 资产缺失、越权或读取异常时的错误说明
   */
  private record AssetBytesResult(byte[] bytes, String contentType, String note, String error) {}
}
