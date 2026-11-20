package com.donts.backend.capture.application.dto;

import com.donts.backend.knowledge.api.KnowledgeApi.DocumentReference;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import lombok.Builder;

/**
 * 所属账号可读取的卡片视图，不含 owner、数据库对象、存储地址和凭据。
 *
 * @param id                    卡片标识
 * @param kind                  note、link、quote 或 image
 * @param source                web、cli 或 extension
 * @param rawText               原始材料
 * @param sourceUrl             原始来源，null 表示无来源
 * @param userTitle             用户标题，null 表示未设置
 * @param note                  用户备注，null 表示未设置
 * @param displayTitle          有界显示标题
 * @param assetIds              不可变的私有资源引用
 * @param tags                  当前卡片标签列表
 * @param organizationState     pending、organized 或 archived
 * @param archivedFrom          归档前状态，未归档为 null
 * @param revision              当前卡片修订
 * @param trashedAt             回收时间，未回收为 null
 * @param createdAt             创建时间
 * @param updatedAt             用户修改时间
 * @param linkedDocuments       当前关联页面的公开摘要，包含已回收状态
 * @param previewTitle          真实网页声明标题，尚未成功时null
 * @param previewDescription    真实网页声明说明，不使用AI生成
 * @param previewSiteName       真实网页声明站点名
 * @param previewImageAssetId   当前禁止下载远程图片，固定null
 * @param previewStatus         真实独立任务状态；无来源卡片为null
 * @param previewSourceRevision 来源不可变版本1，无来源为null
 */
@Builder
public record CaptureView(
    String id,
    String kind,
    String source,
    String rawText,
    @JsonInclude(JsonInclude.Include.ALWAYS) String sourceUrl,
    @JsonInclude(JsonInclude.Include.ALWAYS) String userTitle,
    @JsonInclude(JsonInclude.Include.ALWAYS) String note,
    String displayTitle,
    List<String> assetIds,
    List<String> tags,
    String organizationState,
    @JsonInclude(JsonInclude.Include.ALWAYS) String archivedFrom,
    long revision,
    @JsonInclude(JsonInclude.Include.ALWAYS) Instant trashedAt,
    Instant createdAt,
    Instant updatedAt,
    List<DocumentReference> linkedDocuments,
    @JsonInclude(JsonInclude.Include.ALWAYS) String previewTitle,
    @JsonInclude(JsonInclude.Include.ALWAYS) String previewDescription,
    @JsonInclude(JsonInclude.Include.ALWAYS) String previewSiteName,
    @JsonInclude(JsonInclude.Include.ALWAYS) String previewImageAssetId,
    @JsonInclude(JsonInclude.Include.ALWAYS) String previewStatus,
    @JsonInclude(JsonInclude.Include.ALWAYS) Long previewSourceRevision) {
  public CaptureView {
    assetIds = List.copyOf(assetIds);
    tags = tags == null ? List.of() : List.copyOf(tags);
    linkedDocuments = List.copyOf(linkedDocuments);
  }
}
