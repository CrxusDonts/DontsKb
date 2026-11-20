package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;

/**
 * 收集卡片正式材料与状态；预览、Agent 处理和页面正文不属于此聚合。
 *
 * @param id                卡片标识
 * @param ownerId           可信账号归属，不通过 HTTP 返回
 * @param kind              原始材料类型
 * @param source            收集入口
 * @param rawText           不可变原文
 * @param sourceUrl         不可变原始来源
 * @param userTitle         用户可修改标题
 * @param note              用户可修改备注
 * @param organizationState 整理状态，独立于回收状态
 * @param archivedFrom      归档前状态，仅已归档卡片有值
 * @param revision          单调递增的卡片修订
 * @param trashedAt         回收时刻，null 表示未回收
 * @param createdAt         创建时刻
 * @param updatedAt         用户修改时刻
 * @param assetIds          不可变的有序资源引用
 * @param documentIds       当前页面关联标识
 * @param tags              当前卡片标签名称集合
 */
public record Capture(
    String id,
    String ownerId,
    CaptureKind kind,
    CaptureSource source,
    String rawText,
    String sourceUrl,
    String userTitle,
    String note,
    OrganizationState organizationState,
    OrganizationState archivedFrom,
    long revision,
    Instant trashedAt,
    Instant createdAt,
    Instant updatedAt,
    List<String> assetIds,
    List<String> documentIds,
    List<String> tags) {
  /**
   * 卡片无标题且无正文首行时的默认展示标题。
   */
  public static final String UNTITLED_DISPLAY_TITLE = "无标题卡片";

  public Capture {
    assetIds = List.copyOf(assetIds);
    documentIds = List.copyOf(documentIds);
    tags = tags == null ? List.of() : List.copyOf(tags);
  }

  public static Capture create(String ownerId, CaptureInput input, Instant now) {
    // 分类只使用已保存的原文与来源，不把联网预览或模型结果冒充收集材料。
    CaptureKind kind;
    if (input.sourceUrl() != null) {
      kind =
          input.rawText().isBlank() || input.rawText().strip().equals(input.sourceUrl())
              ? CaptureKind.LINK
              : CaptureKind.QUOTE;
    } else {
      kind = input.rawText().isBlank() ? CaptureKind.IMAGE : CaptureKind.NOTE;
    }
    return new Capture(
        UUID.randomUUID().toString(),
        ownerId,
        kind,
        input.source(),
        input.rawText(),
        input.sourceUrl(),
        input.userTitle(),
        input.note(),
        OrganizationState.PENDING,
        null,
        1,
        null,
        now,
        now,
        input.assetIds(),
        List.of(),
        input.tags());
  }

  public void requireRevision(long baseRevision) {
    if (baseRevision < 1 || revision == Long.MAX_VALUE) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (revision != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  public Capture edit(
      long baseRevision,
      boolean titleProvided,
      String title,
      boolean noteProvided,
      String newNote,
      Instant now) {
    return edit(baseRevision, titleProvided, title, noteProvided, newNote, false, null, now);
  }

  public Capture edit(
      long baseRevision,
      boolean titleProvided,
      String title,
      boolean noteProvided,
      String newNote,
      boolean tagsProvided,
      List<String> newTags,
      Instant now) {
    // 先校验状态和修订，失败不能改写原始材料、来源和资源。
    if (trashedAt != null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    requireRevision(baseRevision);
    if (!titleProvided && !noteProvided && !tagsProvided) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String changedTitle = titleProvided ? CaptureInput.optionalText(title, 300) : userTitle;
    String changedNote = noteProvided ? CaptureInput.optionalText(newNote, 10_000) : note;
    List<String> changedTags = tagsProvided ? CaptureInput.normalizeTags(newTags) : tags;
    return new Capture(
        id,
        ownerId,
        kind,
        source,
        rawText,
        sourceUrl,
        changedTitle,
        changedNote,
        organizationState,
        archivedFrom,
        revision + 1,
        trashedAt,
        createdAt,
        now,
        assetIds,
        documentIds,
        changedTags);
  }

  public Capture withCanonicalTags(List<String> canonicalTags) {
    return new Capture(
        id,
        ownerId,
        kind,
        source,
        rawText,
        sourceUrl,
        userTitle,
        note,
        organizationState,
        archivedFrom,
        revision,
        trashedAt,
        createdAt,
        updatedAt,
        assetIds,
        documentIds,
        canonicalTags);
  }

  public Capture transition(long baseRevision, CaptureAction action, Instant now) {
    // 1. 回收和归档分别检查合法来源状态；同一删除或恢复不能重复递增。
    if ((action == CaptureAction.RESTORE) != (trashedAt != null)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    requireRevision(baseRevision);
    OrganizationState nextState = organizationState;
    OrganizationState previousState = archivedFrom;
    Instant nextTrashedAt = trashedAt;
    switch (action) {
      case TRASH -> nextTrashedAt = now;
      case RESTORE -> nextTrashedAt = null;
      case ARCHIVE -> {
        if (organizationState == OrganizationState.ARCHIVED) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        previousState = organizationState;
        nextState = OrganizationState.ARCHIVED;
      }
      case UNARCHIVE -> {
        if (organizationState != OrganizationState.ARCHIVED) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        nextState = archivedFrom;
        previousState = null;
      }
    }

    // 2. 只生成新的卡片修订，保留原文、来源、资源、页面关联与标签。
    return new Capture(
        id,
        ownerId,
        kind,
        source,
        rawText,
        sourceUrl,
        userTitle,
        note,
        nextState,
        previousState,
        revision + 1,
        nextTrashedAt,
        createdAt,
        now,
        assetIds,
        documentIds,
        tags);
  }

  public Capture withDocuments(long baseRevision, List<String> ids, Instant now) {
    if (trashedAt != null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    requireRevision(baseRevision);
    if (organizationState == OrganizationState.ARCHIVED || ids == null || ids.size() > 50) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    List<String> normalized = ids.stream().map(CaptureInput::id).sorted().toList();
    if (new HashSet<>(normalized).size() != normalized.size()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new Capture(
        id,
        ownerId,
        kind,
        source,
        rawText,
        sourceUrl,
        userTitle,
        note,
        normalized.isEmpty() ? OrganizationState.PENDING : OrganizationState.ORGANIZED,
        null,
        revision + 1,
        null,
        createdAt,
        now,
        assetIds,
        normalized,
        tags);
  }
}
