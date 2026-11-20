package com.donts.backend.agent.infrastructure.persistence.material;

import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.common.json.JsonUtils;
import lombok.Builder;

/**
 * 任务冻结材料的持久化记录。
 *
 * @param id             材料标识，上传正文时继续作为稳定幂等键
 * @param taskId         所属权威任务标识
 * @param ownerId        材料所属可信账号标识
 * @param documentId     文章来源标识；其他来源时为空
 * @param title          冻结时的材料标题
 * @param revision       冻结时的来源修订
 * @param sha256         冻结原文 UTF-8 字节的 SHA-256 摘要
 * @param characters     冻结原文的 UTF-16 字符数
 * @param readCharacters 已连续读取的 UTF-16 字符数
 * @param byteSize       冻结原文 UTF-8 字节数
 * @param body           内联冻结原文；转存附件后为空
 * @param assetId        转存原文的私有附件标识；内联时为空
 * @param captureId      收集来源标识；其他来源时为空
 * @param externalSource 外部来源说明；本地来源时为空
 * @param cardJson       统一展示卡片 JSON，历史旧行未生成时为空
 */
@Builder
public record MaterialRow(
    String id,
    String taskId,
    String ownerId,
    String documentId,
    String title,
    long revision,
    String sha256,
    int characters,
    int readCharacters,
    int byteSize,
    String body,
    String assetId,
    String captureId,
    String externalSource,
    String cardJson) {
  public MaterialView view() {
    MaterialCard card =
        cardJson == null || cardJson.isBlank()
            ? null
            : JsonUtils.fromJson(cardJson, MaterialCard.class);
    return MaterialView.builder()
        .id(id)
        .documentId(documentId)
        .title(title)
        .revision(revision)
        .sha256(sha256)
        .characters(characters)
        .readCharacters(readCharacters)
        .byteSize(byteSize)
        .captureId(captureId)
        .externalSource(externalSource)
        .card(card)
        .build();
  }

  public MaterialContent content() {
    return new MaterialContent(view(), body, assetId);
  }
}
