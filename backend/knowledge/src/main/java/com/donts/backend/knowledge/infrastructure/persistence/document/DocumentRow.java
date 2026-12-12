package com.donts.backend.knowledge.infrastructure.persistence.document;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import com.donts.backend.knowledge.domain.document.model.Document;
import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class DocumentRow {
  /**
   * 文档主键。
   */
  private String id;

  /**
   * 所属账号标识，所有读取与更新都必须限定该值。
   */
  private String ownerId;

  /**
   * 文档标题。
   */
  private String title;

  /**
   * JSONB 在数据库边界的规范 JSON 字符串表示。
   */
  private String contentJson;

  /**
   * 由校验后正文生成的搜索文本。
   */
  private String searchText;

  /**
   * 当前或历史修订号。
   */
  private long revision;

  /**
   * 文档创建时间。
   */
  private Instant createdAt;

  /**
   * 对应修订保存时间。
   */
  private Instant updatedAt;

  /** 完整正文投影共用同一转换，列表摘要不调用。 */
  public Document toDocument() {
    DocumentContent content = JsonUtils.fromJson(contentJson, DocumentContent.class);
    return new Document(id, ownerId, title, content, revision, createdAt, updatedAt);
  }
}
