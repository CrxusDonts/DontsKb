package com.donts.backend.knowledge.application.contentedit;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.application.contentedit.dto.CompiledContentEdit;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.application.exchange.markdown.MarkdownExchangeService;
import com.donts.backend.knowledge.domain.content.edit.EditableContent;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import com.donts.backend.knowledge.domain.content.editor.service.EditorContent;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 公开编辑意图的适配边界：动态属性立即转换为具体节点，领域只处理类型化树。
 */
@Component
@RequiredArgsConstructor
public class ContentEditCompiler {
  /**
   * 复用正式Markdown转换及私有资源元数据解析，不复制转换规则。
   */
  private final MarkdownExchangeService markdown;

  private static String sha256(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException failure) {
      throw new IllegalStateException("JDK SHA-256 unavailable", failure);
    }
  }

  public String requestHash(ContentEditPlan plan) {
    if (plan == null
        || plan.baseRevision() < 1
        || plan.operations() == null
        || plan.operations().size() > 100
        || (plan.operations().isEmpty() && plan.title() == null)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    NodeRules.uuid(plan.operationId());
    validateBudget(plan);
    String encoded = JsonUtils.toCanonicalJson(plan);
    if (encoded.getBytes(StandardCharsets.UTF_8).length > 8_388_608) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return sha256(encoded);
  }

  private void validateBudget(ContentEditPlan plan) {
    // 在编码/复制前限制整份计划携带的原生树总量，不等到最终结果才拒绝峰值载荷。
    ArrayDeque<EditorNode> pending = new ArrayDeque<>();
    long textLength = plan.title() == null ? 0 : plan.title().length();
    int nodeCount = 0;
    for (ContentEditOperation operation : plan.operations()) {
      if (operation == null) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      List<EditorNode> nodes =
          switch (operation) {
            case ContentEditOperation.Insert insert -> insert.nodes();
            case ContentEditOperation.Replace replace ->
                replace.node() == null ? null : List.of(replace.node());
            case ContentEditOperation.Content content -> content.content();
            case ContentEditOperation.Move move -> {
              validateSelection(move.blockIds());
              yield null;
            }
            case ContentEditOperation.Delete delete -> {
              validateSelection(delete.blockIds());
              yield null;
            }
            default -> null;
          };
      if (nodes != null) {
        if (nodes.stream().anyMatch(Objects::isNull)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        pending.addAll(nodes);
      }
      if (operation instanceof ContentEditOperation.Insert insert && insert.markdown() != null) {
        textLength += insert.markdown().length();
      }
      if (operation instanceof ContentEditOperation.Text text) {
        textLength += text.text() == null ? 0 : text.text().length();
        textLength += text.replacement() == null ? 0 : text.replacement().length();
      }
    }
    while (!pending.isEmpty()) {
      EditorNode node = pending.removeFirst();
      if (++nodeCount > EditorContent.MAX_NODES) {
        throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
      }
      textLength += node.ownTextLength();
      pending.addAll(node.children());
    }
    if (textLength > EditorContent.MAX_TEXT_LENGTH) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
  }

  private void validateSelection(List<String> blockIds) {
    if (blockIds == null || blockIds.isEmpty() || blockIds.size() > 100) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public CompiledContentEdit compile(Document current, ContentEditPlan plan, String requestHash) {
    if (current.revision() != plan.baseRevision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    EditableContent tree = new EditableContent(current.content().editor());
    List<MarkdownWarning> warnings = new ArrayList<>();
    for (int index = 0; index < plan.operations().size(); index++) {
      ContentEditOperation operation = plan.operations().get(index);
      switch (operation) {
        case ContentEditOperation.Insert insert -> {
          if ((insert.nodes() == null) == (insert.markdown() == null)) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
          List<EditorNode> nodes = insert.nodes();
          if (insert.markdown() != null) {
            MarkdownImportResult parsed = markdown.preview(current.ownerId(), insert.markdown());
            warnings.addAll(parsed.warnings());
            int[] sequence = {0};
            List<EditorNode> renamed = new ArrayList<>();
            for (EditorNode node : parsed.content().editor().children()) {
              renamed.add(markdownIdentities(node, plan.operationId(), index, sequence));
            }
            nodes = renamed;
          }
          tree.insert(insert.parentBlockId(), insert.beforeBlockId(), nodes);
        }
        case ContentEditOperation.Replace replace ->
            tree.replace(replace.blockId(), replace.node());
        case ContentEditOperation.Content content -> {
          if (content.content() == null) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
          tree.setContent(content.blockId(), content.content());
        }
        case ContentEditOperation.Attributes attributes -> {
          if (attributes.attributes() == null
              || attributes.attributes().isEmpty()
              || attributes.attributes().containsKey(TiptapAttributes.BLOCK_ID)) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
          tree.setAttributes(
              attributes.blockId(),
              original -> {
                Map<String, Object> merged = new LinkedHashMap<>(TiptapNodes.attributes(original));
                merged.putAll(attributes.attributes());
                return TiptapNodes.node(
                    original.type(), merged, original.text(), original.content(), original.marks());
              });
        }
        case ContentEditOperation.Text text ->
            tree.replaceText(
                text.blockId(),
                text.text(),
                text.replacement(),
                text.expectedOccurrences() == null ? 1 : text.expectedOccurrences());
        case ContentEditOperation.Move move ->
            tree.move(move.blockIds(), move.parentBlockId(), move.beforeBlockId());
        case ContentEditOperation.Delete delete -> tree.delete(delete.blockIds());
      }
    }

    // 最终重建与原生全文校验完成后，才归一化标题和计算无时间依赖的候选摘要。
    DocumentContent content = new DocumentContent(4, tree.finish());
    Document candidate =
        current.save(
            plan.baseRevision(),
            plan.title() == null ? current.title() : plan.title(),
            content,
            current.updatedAt());
    String resultHash =
        sha256(JsonUtils.toCanonicalJson(Map.of("title", candidate.title(), "content", content)));
    String digest =
        sha256(
            "content-edit-v1\n"
                + current.ownerId()
                + "\n"
                + current.id()
                + "\n"
                + current.revision()
                + "\n"
                + requestHash
                + "\n"
                + resultHash);
    Map<String, BlockState> before = blocks(current.content().editor());
    Map<String, BlockState> after = blocks(content.editor());
    LinkedHashSet<String> ids = new LinkedHashSet<>(before.keySet());
    ids.addAll(after.keySet());
    List<String> changed =
        ids.stream().filter(id -> !Objects.equals(before.get(id), after.get(id))).toList();
    int count = changed.size();
    List<MarkdownWarning> distinctWarnings = warnings.stream().distinct().toList();
    ContentEditPreview preview =
        ContentEditPreview.builder()
            .documentId(current.id())
            .baseRevision(current.revision())
            .operationId(plan.operationId())
            .digest(digest)
            .resultHash(resultHash)
            .title(candidate.title())
            .changedBlockIds(changed.subList(0, Math.min(200, count)))
            .changedBlockCount(count)
            .truncated(count > 200)
            .warnings(distinctWarnings)
            .build();
    return new CompiledContentEdit(candidate.title(), content, preview);
  }

  private EditorNode markdownIdentities(
      EditorNode node, String operationId, int index, int[] sequence) {
    Map<String, Object> originalAttributes = TiptapNodes.attributes(node);
    Map<String, Object> attributes =
        new LinkedHashMap<>(originalAttributes == null ? Map.of() : originalAttributes);
    if (node.blockId() != null) {
      String seed = "content-edit-v1:" + operationId + ":" + index + ":" + sequence[0]++;
      attributes.put(
          TiptapAttributes.BLOCK_ID,
          UUID.nameUUIDFromBytes(seed.getBytes(StandardCharsets.UTF_8)).toString());
    }
    List<EditorNode> children = null;
    if (node.content() != null) {
      children = new ArrayList<>();
      for (EditorNode child : node.content()) {
        children.add(markdownIdentities(child, operationId, index, sequence));
      }
    }
    return TiptapNodes.node(
        node.type(), attributes.isEmpty() ? null : attributes, node.text(), children, node.marks());
  }

  private Map<String, BlockState> blocks(EditorNode root) {
    Map<String, BlockState> result = new LinkedHashMap<>();
    ArrayDeque<Frame> pending = new ArrayDeque<>();
    pending.push(new Frame(root, null, 0));
    while (!pending.isEmpty()) {
      Frame frame = pending.pop();
      EditorNode node = frame.node();
      if (node.blockId() != null) {
        result.put(node.blockId(), new BlockState(node, frame.parentBlockId(), frame.position()));
      }
      for (int index = node.children().size() - 1; index >= 0; index--) {
        pending.push(new Frame(node.children().get(index), node.blockId(), index));
      }
    }
    return result;
  }

  /**
   * 原生块与其直接位置，用于识别移动和子树变化。
   *
   * @param node          完整原生节点
   * @param parentBlockId 直接父块，根子项为空
   * @param position      直接子序
   */
  private record BlockState(EditorNode node, String parentBlockId, int position) {}

  /**
   * 有界树遍历帧。
   *
   * @param node          原生节点
   * @param parentBlockId 直接父块
   * @param position      直接子序
   */
  private record Frame(EditorNode node, String parentBlockId, int position) {}
}
