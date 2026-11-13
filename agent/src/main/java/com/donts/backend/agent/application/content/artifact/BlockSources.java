package com.donts.backend.agent.application.content.artifact;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.*;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import java.nio.*;
import java.nio.charset.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 从本人实际文章/实际块取源，版本或摘要改变后旧游标不能续读。
 */
@Component
@RequiredArgsConstructor
public class BlockSources {
  /**
   * 固定协议字面量。
   */
  private static final String PROTOCOL_1 = ":";

  /**
   * 实际修订与原生正文。
   */
  private final KnowledgeApi knowledge;

  /**
   * 私有完整源的归属及字节。
   */
  private final org.springframework.beans.factory.ObjectProvider<AssetApi> assets;

  /**
   * 冻结本人任务材料，不把源字节塞入SSE。
   */
  private final com.donts.backend.agent.application.task.port.TaskStore tasks;

  /**
   * Mermaid大源使用原材料ID幂等卸载。
   */
  private final org.springframework.beans.factory.ObjectProvider<
          com.donts.backend.asset.api.AssetUploadApi>
      uploads;

  public Map<String, Object> read(
      ExecutionLease lease, String document, String block, long revision, String cursor) {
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
    if (node instanceof CodeBlockNode code
        && "mermaid".equalsIgnoreCase(code.attributes().language().value())) {
      source =
          code.children().stream()
              .map(child -> child.text() == null ? "" : child.text())
              .collect(java.util.stream.Collectors.joining());
    } else if (node instanceof DiagramNode diagram) {
      sourceAsset = diagram.attributes().sourceAssetId().value();
      source =
          asset(lease.ownerId(), diagram.attributes().sourceAssetId().value(), 2 * 1024 * 1024);
    } else if (node instanceof HtmlEmbedNode html) {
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
            lease.ownerId() + PROTOCOL_1 + document + PROTOCOL_1 + block + PROTOCOL_1 + revision,
            source,
            cursor);
    String material = freeze(lease, document, block, revision, source, sourceAsset);
    result.put("sourceMaterialId", material);
    return result;
  }

  private String freeze(
      ExecutionLease lease,
      String document,
      String block,
      long revision,
      String source,
      String asset) {
    String digest = DocumentArtifacts.hash(source);
    byte[] bytes = source.getBytes(StandardCharsets.UTF_8);
    String identity =
        lease.ownerId()
            + ":"
            + lease.taskId()
            + ":"
            + lease.goalRevision()
            + ":"
            + document
            + ":"
            + block
            + ":"
            + revision
            + ":"
            + digest;
    String id = UUID.nameUUIDFromBytes(identity.getBytes(StandardCharsets.UTF_8)).toString();
    com.donts.backend.agent.application.material.dto.MaterialView metadata =
        com.donts.backend.agent.application.material.dto.MaterialView.builder()
            .id(id)
            .externalSource("document-block:" + document + ":" + block + ":" + revision)
            .title("文章块完整源码")
            .revision(revision)
            .sha256(digest)
            .characters(source.length())
            .readCharacters(0)
            .byteSize(bytes.length)
            .build();
    com.donts.backend.agent.application.material.dto.MaterialContent material =
        new com.donts.backend.agent.application.material.dto.MaterialContent(
            metadata, asset == null ? source : null, asset);
    com.donts.backend.agent.application.material.dto.MaterialContent saved =
        tasks.saveMaterial(lease, material);
    if (saved.body() != null && bytes.length > 16384) {
      com.donts.backend.asset.api.AssetUploadApi uploader = uploads.getIfAvailable();
      if (uploader == null) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      AssetApi.AssetView stored =
          uploader.uploadOnce(lease.ownerId(), id, "agent-block-source.txt", "text/plain", bytes);
      tasks.materialBlob(lease, saved.metadata().sourceId(), stored.id());
    }
    return saved.metadata().id();
  }

  public Map<String, Object> artifact(
      ExecutionLease lease,
      com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact artifact,
      String cursor) {
    if (artifact.sourceAssetId() == null) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    String source = asset(lease.ownerId(), artifact.sourceAssetId(), 5 * 1024 * 1024);
    if (!DocumentArtifacts.hash(source).equals(artifact.sourceHash())) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return page(
        lease.ownerId() + PROTOCOL_1 + artifact.id() + PROTOCOL_1 + artifact.version(),
        source,
        cursor);
  }

  private String asset(String owner, String id, int maximum) {
    AssetApi available = assets.getIfAvailable();
    if (available == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    AssetApi.AssetView metadata = available.get(owner, id);
    if (metadata.size() > maximum
        || !(metadata.contentType().startsWith("text/")
            || Set.of("application/xml", "application/json", "application/vnd.jgraph.mxfile")
                .contains(metadata.contentType()))) {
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

  private static Map<String, Object> page(String scope, String source, String cursor) {
    String hash = DocumentArtifacts.hash(source);
    String binding = DocumentArtifacts.hash(scope + PROTOCOL_1 + hash);
    int offset = 0;
    if (cursor != null) {
      try {
        String decoded = new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8);
        String[] parts = decoded.split(PROTOCOL_1);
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
                .encodeToString((binding + PROTOCOL_1 + end).getBytes(StandardCharsets.UTF_8)));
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
}
