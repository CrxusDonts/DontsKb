package com.donts.backend.knowledge.application.importexport;

import static com.donts.backend.knowledge.api.content.TiptapAttributes.ASSET_ID;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.FILENAME;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.MIME_TYPE;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.PREVIEW_ASSET_ID;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.SIZE;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.SOURCE_ASSET_ID;

import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi.ImportDocument;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.importexport.dto.ImportReservation;
import com.donts.backend.knowledge.application.importexport.planning.ImportPlanner;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.importexport.model.ExchangeLimits;
import com.donts.backend.knowledge.domain.importexport.model.ImportOperation;
import com.donts.backend.knowledge.domain.importexport.model.ImportPlan;
import com.donts.backend.knowledge.domain.importexport.model.SourceFile;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

@Service
@ConditionalOnProperty(name = "backend.asset.enabled", havingValue = "true")
@RequiredArgsConstructor
@Slf4j
public class WorkspaceImporter {
  /**
   * 全量预检与原始文件摘要。
   */
  private final ImportPlanner planner;

  /**
   * 不含远程I/O的短事务与原子提交边界。
   */
  private final ImportTransactions transactions;

  /**
   * 私有不可变文件的唯一公开上传入口。
   */
  private final AssetApi assets;

  public ImportOperation confirm(
      String owner, List<SourceFile> files, String digest, String operationId) {
    ExchangeLimits.uuid(operationId);
    ImportPlan plan = planner.plan(files);
    if (digest == null || !digest.equals(plan.digest())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    ImportReservation reservation = transactions.reserve(owner, operationId, plan);
    if (!reservation.fresh()) {
      return reservation.operation();
    }
    // 1. 所有语法、引用与预算通过后，才在数据库事务之外上传本次新资源。
    List<String> uploaded = new ArrayList<>();
    Map<String, AssetView> real = new HashMap<>();
    try {
      for (ImportPlan.PlannedAsset file : plan.assets()) {
        AssetView actual = assets.upload(owner, file.filename(), file.mimeType(), file.bytes());
        uploaded.add(actual.id());
        real.put(file.id(), actual);
        transactions.progress(owner, operationId, uploaded, false);
      }
      // 2. 用真实上传元数据替换临时ID；知识模块在同一提交事务重新校验归属/用途。
      List<ImportDocument> documents = new ArrayList<>();
      for (ImportPlan.PlannedDocument page : plan.documents()) {
        documents.add(
            new ImportDocument(
                page.id(),
                page.title(),
                replaceAssets(page.content(), real),
                page.parentId(),
                page.position(),
                page.tags(),
                page.attachmentIds().stream()
                    .map(
                        id -> {
                          AssetView asset = real.get(id);
                          if (asset == null) {
                            throw ExchangeLimits.invalid();
                          }
                          return asset.id();
                        })
                    .toList()));
      }
      return transactions.complete(owner, operationId, plan, documents, uploaded);
    } catch (RuntimeException failure) {
      try {
        transactions.progress(owner, operationId, uploaded, true);
      } catch (RuntimeException persistenceFailure) {
        failure.addSuppressed(persistenceFailure);
        log.warn("离线导入状态记录失败，操作 {}", operationId);
      }
      // 已上传字节保留；不冒险自动删除用户资源或重复提交页面。
      throw failure;
    }
  }

  public static DocumentContent replaceAssets(
      DocumentContent content, Map<String, AssetView> mapping) {
    return new DocumentContent(4, replaceNode(content.editor(), mapping));
  }

  private static EditorNode replaceNode(EditorNode node, Map<String, AssetView> mapping) {
    Map<String, Object> attributes = TiptapNodes.attributes(node);
    Map<String, Object> attrs = attributes == null ? null : new LinkedHashMap<>(attributes);
    if (attrs != null) {
      for (String key : List.of(ASSET_ID, SOURCE_ASSET_ID, PREVIEW_ASSET_ID)) {
        if (attrs.get(key) instanceof String id) {
          AssetView actual = mapping.get(id);
          if (actual == null) {
            throw ExchangeLimits.invalid();
          }
          attrs.put(key, actual.id());
          if (key.equals(ASSET_ID)) {
            attrs.put(FILENAME, actual.fileName());
            attrs.put(MIME_TYPE, actual.contentType());
            attrs.put(SIZE, actual.size());
          }
        }
      }
    }
    List<EditorNode> children = node.content() == null ? null : new ArrayList<>();
    if (children != null) {
      for (EditorNode child : node.children()) {
        children.add(replaceNode(child, mapping));
      }
    }
    return TiptapNodes.node(node.type(), attrs, node.text(), children, node.marks());
  }
}
