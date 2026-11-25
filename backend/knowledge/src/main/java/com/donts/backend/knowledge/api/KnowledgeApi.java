package com.donts.backend.knowledge.api;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 其他业务关联知识页面的公开入口，不暴露正文或知识模块持久化实现。
 */
public interface KnowledgeApi {
  /**
   * 批量读取归属页面摘要，包含回收页面以诚实显示已有关联；缺失或外部页面不返回。
   */
  List<DocumentReference> listOwnedDocuments(String ownerId, List<String> ids);

  /**
   * 当前事务内验证所有目标活动且归属正确，并以共享行锁防止关联提交前被删除。
   */
  List<DocumentReference> requireActiveDocuments(String ownerId, List<String> ids);

  /**
   * 读取活动文档与标签的一致快照，正文采用已经公开版本化的不可变内容契约。
   */
  DocumentSnapshot readSnapshot(String ownerId, String documentId);

  /**
   * 读取活动文档的指定不可变修订。修订为 0 时读取当前正文。
   */
  DocumentRevisionSnapshot readRevision(String ownerId, String documentId, long revision);

  /**
   * 其他业务确认转换时复用幂等创建、导航、资源校验及不可变历史事务。
   */
  DocumentSnapshot createDocument(
      String ownerId,
      String operationId,
      String title,
      DocumentContent content,
      String parentId,
      Integer position);

  /**
   * 其他业务确认追加时复用完整正文CAS保存，不绕过资源校验和历史。
   */
  DocumentSnapshot saveDocument(
      String ownerId, String documentId, long baseRevision, String title, DocumentContent content);

  /**
   * 解析离线文件；元数据由可信模块从已持有字节推导，确认保存仍重新校验真实归属。
   */
  MarkdownConversion parseMarkdown(String markdown, List<AssetView> metadata);

  /**
   * 从完整正文生成交换文本，不修改原文。
   */
  MarkdownText renderMarkdown(DocumentContent content);

  /**
   * 从一致快照读取选中页面及可选的后代；总数超过 100 个时拒绝请求，不截断结果。
   */
  List<ExportDocument> readExportSnapshot(
      String ownerId, List<String> documentIds, boolean includeDescendants);

  /**
   * 只创建预分配新UUID的整批页面，正文/历史/导航/标签与调用方收据在一个事务中提交。
   */
  List<DocumentSnapshot> importDocuments(String ownerId, List<ImportDocument> documents);

  /**
   * @param code 固定告警编码
   * @param desc 固定中文说明
   */
  record ConversionWarning(String code, String desc) {}

  /**
   * @param content  已通过领域校验的原生正文
   * @param warnings 转换警告
   */
  record MarkdownConversion(DocumentContent content, List<ConversionWarning> warnings) {
    public MarkdownConversion {
      warnings = List.copyOf(warnings);
    }
  }

  /**
   * @param markdown CommonMark标准文本
   * @param warnings 转换警告
   */
  record MarkdownText(String markdown, List<ConversionWarning> warnings) {
    public MarkdownText {
      warnings = List.copyOf(warnings);
    }
  }

  /**
   * @param document      当前活动正文与标签的一致快照
   * @param parentId      所选集合内父页面，null为根
   * @param position      同级0基顺序
   * @param attachmentIds 手工附件列表，按绑定顺序保留
   */
  record ExportDocument(
      DocumentSnapshot document, String parentId, int position, List<String> attachmentIds) {
    public ExportDocument {
      attachmentIds = attachmentIds == null ? List.of() : List.copyOf(attachmentIds);
    }

    public ExportDocument(DocumentSnapshot document, String parentId, int position) {
      this(document, parentId, position, List.of());
    }
  }

  /**
   * @param id            调用方预分配的新UUID，只能新建
   * @param title         新页面标题
   * @param content       完整正文
   * @param parentId      本批内部父页面或null
   * @param position      同批同级0基位置
   * @param tags          标签名称，最多20个
   * @param attachmentIds 要同事务绑定的私有手工附件，最多100个
   */
  @Builder
  record ImportDocument(
      String id,
      String title,
      DocumentContent content,
      String parentId,
      int position,
      List<String> tags,
      List<String> attachmentIds) {
    public ImportDocument {
      tags = tags == null ? null : List.copyOf(tags);
      attachmentIds = attachmentIds == null ? List.of() : List.copyOf(attachmentIds);
    }

    public ImportDocument(
        String id,
        String title,
        DocumentContent content,
        String parentId,
        int position,
        List<String> tags) {
      this(id, title, content, parentId, position, tags, List.of());
    }
  }

  /**
   * 显式公开的文档快照；消费者不访问知识模块仓储与应用实现。
   *
   * @param id        文档主键
   * @param title     当前标题
   * @param content   已校验版本化正文，原生v4保持完整Tiptap树
   * @param revision  快照修订
   * @param updatedAt 正文更新时间
   * @param tags      当次归属标签快照
   */
  @Builder
  record DocumentSnapshot(
      String id,
      String title,
      DocumentContent content,
      long revision,
      Instant updatedAt,
      List<TagReference> tags) {
    public DocumentSnapshot {
      tags = List.copyOf(tags);
    }
  }

  /** 活动文档在一次保存时的标题、正文和修订。 */
  record DocumentRevisionSnapshot(
      String id, String title, DocumentContent content, long revision) {}

  /**
   * 关联业务使用的标签快照。
   *
   * @param id   标签主键
   * @param name 当前名称
   */
  record TagReference(String id, String name) {}

  /**
   * 页面关联的稳定公开视图。
   *
   * @param id       页面标识
   * @param title    当前标题
   * @param revision 当前正文修订
   * @param trashed  是否已进入回收站
   */
  record DocumentReference(String id, String title, long revision, boolean trashed) {}
}
