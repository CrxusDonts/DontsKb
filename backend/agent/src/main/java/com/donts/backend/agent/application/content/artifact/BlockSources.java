package com.donts.backend.agent.application.content.artifact;

import com.donts.backend.agent.application.content.artifact.dto.ArtifactKind;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactOrigin;
import com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact;
import com.donts.backend.agent.application.material.MaterialCards;
import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialCardKind;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.common.error.*;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import java.nio.*;
import java.nio.charset.*;
import java.util.*;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;

/**
 * 读取本人文章中的块源码；版本或摘要变化后，旧游标不能续读。
 */
@Component
@RequiredArgsConstructor
public class BlockSources {
  /**
   * 复合游标与材料指纹分隔符。
   */
  private static final String KEY_DELIMITER = ":";

  /**
   * 允许直接作为文本源码读取的文本媒体类型前缀。
   */
  private static final String TEXT_MIME_PREFIX = "text/";

  /**
   * draw.io 原生图源使用的专用 MIME 类型。
   */
  private static final String APPLICATION_MXFILE = "application/vnd.jgraph.mxfile";

  /**
   * 允许读取为块源码的非 text/* 文本格式媒体类型集合。
   */
  private static final Set<String> ALLOWED_STRUCTURED_TEXT_MIMES =
      Set.of(MediaType.APPLICATION_XML_VALUE, MediaType.APPLICATION_JSON_VALUE, APPLICATION_MXFILE);

  /**
   * 实际修订与原生正文。
   */
  private final KnowledgeApi knowledge;

  /**
   * 私有完整源的归属及字节。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 冻结本人任务材料，不把源字节塞入SSE。
   */
  private final TaskMaterialStore tasks;

  /**
   * Mermaid大源使用原材料ID幂等卸载。
   */
  private final ObjectProvider<AssetUploadApi> uploads;

  private static Map<String, Object> page(String scope, String source, String cursor) {
    String hash = DocumentArtifacts.hash(source);
    String binding = DocumentArtifacts.hash(scope + KEY_DELIMITER + hash);
    int offset = 0;
    if (cursor != null) {
      try {
        String decoded = new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8);
        String[] parts = decoded.split(KEY_DELIMITER);
        if (parts.length != 2 || !parts[0].equals(binding)) {
          throw new IllegalArgumentException();
        }
        offset = Integer.parseInt(parts[1]);
      } catch (IllegalArgumentException invalid) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
    }
    if (offset < 0
        || offset > source.length()
        || offset < source.length() && Character.isLowSurrogate(source.charAt(offset))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    int end = Math.min(source.length(), offset + 12000);
    if (end < source.length() && Character.isLowSurrogate(source.charAt(end))) {
      end--;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("sourceHash", hash);
    result.put("offset", offset);
    result.put("source", source.substring(offset, end));
    result.put("complete", end == source.length());
    result.put("truncated", end < source.length());
    result.put(
        "cursor",
        end == source.length()
            ? null
            : Base64.getUrlEncoder()
                .withoutPadding()
                .encodeToString((binding + KEY_DELIMITER + end).getBytes(StandardCharsets.UTF_8)));
    return result;
  }

  private static EditorNode find(EditorNode node, String block) {
    if (Objects.equals(node.blockId(), block)) {
      return node;
    }
    for (EditorNode child : node.children()) {
      EditorNode found = find(child, block);
      if (found != null) {
        return found;
      }
    }
    return null;
  }

  public Map<String, Object> read(
      RunLease lease, String document, String block, long revision, String cursor) {
    return read(lease, document, block, revision, cursor, false);
  }

  public Map<String, Object> readForWorkflow(
      RunLease lease, String document, String block, long revision, String cursor) {
    return read(lease, document, block, revision, cursor, true);
  }

  private Map<String, Object> read(
      RunLease lease,
      String document,
      String block,
      long revision,
      String cursor,
      boolean includeContext) {
    KnowledgeApi.DocumentSnapshot snapshot = knowledge.readSnapshot(lease.ownerId(), document);
    if (snapshot.revision() != revision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    EditorNode node = find(snapshot.content().editor(), block);
    if (node == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    String source;
    String sourceAsset = null;
    ArtifactKind editableKind = null;
    if (node instanceof CodeBlockNode code
        && ArtifactKind.MERMAID.getCode().equalsIgnoreCase(code.attributes().language().value())) {
      editableKind = ArtifactKind.MERMAID;
      source =
          code.children().stream()
              .map(child -> child.text() == null ? "" : child.text())
              .collect(Collectors.joining());
    } else if (node instanceof DiagramNode diagram) {
      editableKind = ArtifactKind.DRAWIO;
      sourceAsset = diagram.attributes().sourceAssetId().value();
      source =
          asset(lease.ownerId(), diagram.attributes().sourceAssetId().value(), 2 * 1024 * 1024);
    } else if (node instanceof HtmlEmbedNode html) {
      editableKind = ArtifactKind.HTML;
      sourceAsset = html.attributes().assetId().value();
      source = asset(lease.ownerId(), html.attributes().assetId().value(), 5 * 1024 * 1024);
    } else if (node instanceof AttachmentNode attachment) {
      sourceAsset = attachment.attributes().assetId().value();
      source = asset(lease.ownerId(), attachment.attributes().assetId().value(), 5 * 1024 * 1024);
    } else {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Map<String, Object> result =
        page(
            lease.ownerId()
                + KEY_DELIMITER
                + document
                + KEY_DELIMITER
                + block
                + KEY_DELIMITER
                + revision,
            source,
            cursor);
    if (editableKind != null
        && editableKind.exceedsTextSourceBudget(
            source.getBytes(StandardCharsets.UTF_8).length, source.length())) {
      editableKind = null;
    }
    String material =
        freeze(
            lease, document, snapshot.title(), node, revision, source, sourceAsset, editableKind);
    result.put("sourceMaterialId", material);
    if (editableKind != null) {
      result.put("editableArtifactKind", editableKind.getCode());
      result.put(
          "sourceEditHint",
          "用 prepare_document_artifact(kind, sourceMaterialId, edits) 准备替换作品，仍需作品校验和文章审批。");
    }
    if (includeContext && cursor == null) {
      result.put("articleTitle", snapshot.title());
      result.put("nearbyText", nearbyText(snapshot.content().editor(), node));
    }
    return result;
  }

  private static String nearbyText(EditorNode parent, EditorNode selected) {
    List<EditorNode> children = parent.children();
    for (int index = 0; index < children.size(); index++) {
      EditorNode child = children.get(index);
      if (child == selected) {
        StringBuilder text = new StringBuilder();
        if (index > 0) {
          appendText(children.get(index - 1), text, 600);
        }
        if (index + 1 < children.size()) {
          text.append('\n');
          appendText(children.get(index + 1), text, text.length() + 600);
        }
        return text.toString().strip();
      }
      String nested = nearbyText(child, selected);
      if (nested != null) {
        return nested;
      }
    }
    return null;
  }

  private static void appendText(EditorNode node, StringBuilder text, int limit) {
    if (node instanceof CodeBlockNode || text.length() >= limit) {
      return;
    }
    if (node.text() != null) {
      String value = node.text();
      int end = Math.min(value.length(), limit - text.length());
      if (end < value.length() && Character.isLowSurrogate(value.charAt(end))) {
        end--;
      }
      text.append(value, 0, end);
    }
    for (EditorNode child : node.children()) {
      appendText(child, text, limit);
    }
  }

  private String freeze(
      RunLease lease,
      String document,
      String documentTitle,
      EditorNode node,
      long revision,
      String source,
      String asset,
      ArtifactKind editableKind) {
    String digest = DocumentArtifacts.hash(source);
    byte[] bytes = source.getBytes(StandardCharsets.UTF_8);
    String block = node.blockId();
    String blockSource =
        MaterialView.DOCUMENT_BLOCK_PREFIX
            + document
            + KEY_DELIMITER
            + block
            + KEY_DELIMITER
            + revision;
    String editableSuffix = "";
    if (editableKind != null) {
      boolean externalResources =
          node instanceof HtmlEmbedNode html && html.attributes().externalResources().value();
      editableSuffix =
          String.join(
              KEY_DELIMITER,
              "",
              editableKind.getCode(),
              ArtifactReferences.blockFingerprint(node),
              Boolean.toString(externalResources));
    }
    String identity =
        lease.ownerId()
            + KEY_DELIMITER
            + lease.taskId()
            + KEY_DELIMITER
            + lease.goalRevision()
            + KEY_DELIMITER
            + document
            + KEY_DELIMITER
            + block
            + KEY_DELIMITER
            + revision
            + KEY_DELIMITER
            + digest
            + editableSuffix;
    String id = UUID.nameUUIDFromBytes(identity.getBytes(StandardCharsets.UTF_8)).toString();
    MaterialCard card = MaterialCards.documentBlock(documentTitle, revision, source);
    MaterialView metadata =
        MaterialView.builder()
            .id(id)
            .externalSource(blockSource + editableSuffix)
            .title("文章块完整源码")
            .revision(revision)
            .sha256(digest)
            .characters(source.length())
            .readCharacters(0)
            .byteSize(bytes.length)
            .card(card)
            .build();
    MaterialContent material = new MaterialContent(metadata, asset == null ? source : null, asset);
    MaterialContent saved = tasks.saveMaterial(lease, material);
    if (saved.body() != null && bytes.length > 16384) {
      AssetUploadApi uploader = uploads.getIfAvailable();
      if (uploader == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      AssetApi.AssetView stored =
          uploader.uploadOnce(
              lease.ownerId(), id, "agent-block-source.txt", MediaType.TEXT_PLAIN_VALUE, bytes);
      tasks.materialBlob(lease, saved.metadata().sourceId(), stored.id());
    }
    return saved.metadata().id();
  }

  public static Optional<ArtifactOrigin> editableOrigin(MaterialView material, ArtifactKind kind) {
    String origin = material.externalSource();
    if (kind == ArtifactKind.IMAGE
        || material.card() == null
        || material.card().kind() != MaterialCardKind.DOCUMENT
        || origin == null
        || !origin.startsWith(MaterialView.DOCUMENT_BLOCK_PREFIX)) {
      return Optional.empty();
    }
    String[] parts =
        origin.substring(MaterialView.DOCUMENT_BLOCK_PREFIX.length()).split(KEY_DELIMITER);
    if (parts.length != 6
        || !parts[2].equals(Long.toString(material.revision()))
        || !parts[3].equals(kind.getCode())
        || !parts[4].matches("[0-9a-f]{64}")
        || !(parts[5].equals("false") || kind == ArtifactKind.HTML && parts[5].equals("true"))) {
      return Optional.empty();
    }
    return Optional.of(
        new ArtifactOrigin(parts[0], parts[1], parts[4], Boolean.parseBoolean(parts[5])));
  }

  public Map<String, Object> artifact(RunLease lease, DocumentArtifact artifact, String cursor) {
    return page(
        lease.ownerId() + KEY_DELIMITER + artifact.id() + KEY_DELIMITER + artifact.version(),
        artifactText(lease, artifact),
        cursor);
  }

  public String artifactText(RunLease lease, DocumentArtifact artifact) {
    if (artifact.sourceAssetId() == null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    String source = asset(lease.ownerId(), artifact.sourceAssetId(), 5 * 1024 * 1024);
    if (!DocumentArtifacts.hash(source).equals(artifact.sourceHash())) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return source;
  }

  private String asset(String owner, String id, int maximum) {
    AssetApi available = assets.getIfAvailable();
    if (available == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    AssetApi.AssetView metadata = available.get(owner, id);
    if (metadata.size() > maximum
        || !(metadata.contentType().startsWith(TEXT_MIME_PREFIX)
            || ALLOWED_STRUCTURED_TEXT_MIMES.contains(metadata.contentType()))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    AssetApi.AssetDownload download = available.read(owner, id);
    byte[] bytes = download.bytes();
    try {
      String source = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
      if (bytes.length != metadata.size()
          || !DocumentArtifacts.hash(source).equals(metadata.sha256())) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      return source;
    } catch (CharacterCodingException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
