package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.net.URI;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * 收集卡片聚合根（Capture Engine v2）。
 *
 * @param id             卡片主键
 * @param ownerId        可信账号归属
 * @param kind           卡片材料分类（note / link / quote / image）
 * @param rawText        不可变原始文本
 * @param sourceUrl      不可变来源 URL
 * @param sourceHostname 来源 URL 主机名投影
 * @param title          用户设置的标题，null 表示未设置
 * @param pinned         是否置顶
 * @param archived       是否归档
 * @param revision       单调递增修订号
 * @param trashedAt      回收时刻，null 表示正常
 * @param createdAt      创建时刻
 * @param updatedAt      用户操作更新时间
 * @param assets         卡片附件列表（含图片尺寸）
 * @param tags           卡片标签列表（含 user/ai 来源）
 */
public record Capture(
    String id,
    String ownerId,
    CaptureKind kind,
    String rawText,
    String sourceUrl,
    String sourceHostname,
    String title,
    boolean pinned,
    boolean archived,
    long revision,
    Instant trashedAt,
    Instant createdAt,
    Instant updatedAt,
    List<CaptureAsset> assets,
    List<CaptureTag> tags) {
  /**
   * 卡片无用户标题、无网页标题且无正文首行时的默认显示标题。
   */
  public static final String UNTITLED_DISPLAY_TITLE = "无标题卡片";

  public Capture {
    assets = assets == null ? List.of() : List.copyOf(assets);
    tags = tags == null ? List.of() : List.copyOf(tags);
  }

  public static Capture create(
      String ownerId, CaptureCreationInput input, List<CaptureAsset> resolvedAssets, Instant now) {
    CaptureKind kind;
    if (input.sourceUrl() != null) {
      kind =
          input.rawText().isBlank() || input.rawText().strip().equals(input.sourceUrl())
              ? CaptureKind.LINK
              : CaptureKind.QUOTE;
    } else {
      kind = input.rawText().isBlank() ? CaptureKind.IMAGE : CaptureKind.NOTE;
    }
    List<CaptureTag> initialTags =
        input.tags().stream().map(name -> new CaptureTag(name, TagOrigin.USER)).toList();
    return new Capture(
        UUID.randomUUID().toString(),
        ownerId,
        kind,
        input.rawText(),
        input.sourceUrl(),
        CaptureValidation.extractHostname(input.sourceUrl()),
        input.title(),
        false,
        false,
        1L,
        null,
        now,
        now,
        resolvedAssets,
        initialTags);
  }

  public void requireNotTrashed() {
    if (trashedAt != null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  public void requireTrashed() {
    if (trashedAt == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public Capture applyPatch(CapturePatch patch, Instant now) {
    requireNotTrashed();
    if (patch.baseRevision() != null && patch.baseRevision() != revision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    String nextTitle = patch.titleProvided() ? patch.title() : title;
    boolean nextPinned = patch.pinned() != null ? patch.pinned() : pinned;
    boolean nextArchived = patch.archived() != null ? patch.archived() : archived;
    return new Capture(
        id,
        ownerId,
        kind,
        rawText,
        sourceUrl,
        sourceHostname,
        nextTitle,
        nextPinned,
        nextArchived,
        Math.addExact(revision, 1L),
        trashedAt,
        createdAt,
        now,
        assets,
        tags);
  }

  public Capture trash(Instant now) {
    if (trashedAt != null) {
      return this;
    }
    return new Capture(
        id,
        ownerId,
        kind,
        rawText,
        sourceUrl,
        sourceHostname,
        title,
        pinned,
        archived,
        Math.addExact(revision, 1L),
        now,
        createdAt,
        now,
        assets,
        tags);
  }

  public Capture restore(Instant now) {
    if (trashedAt == null) {
      return this;
    }
    return new Capture(
        id,
        ownerId,
        kind,
        rawText,
        sourceUrl,
        sourceHostname,
        title,
        pinned,
        archived,
        Math.addExact(revision, 1L),
        null,
        createdAt,
        now,
        assets,
        tags);
  }

  public String displayTitle(String snapshotTitle) {
    return displayTitle(kind, title, rawText, sourceUrl, snapshotTitle);
  }

  /** 卡片与只读导航投影共用的显示规则。 */
  public static String displayTitle(
      CaptureKind kind, String title, String rawText, String sourceUrl, String snapshotTitle) {
    if (title != null && !title.isBlank()) {
      return title;
    }
    if (kind == CaptureKind.LINK && snapshotTitle != null && !snapshotTitle.isBlank()) {
      return CaptureValidation.truncateCodePoints(
          snapshotTitle.strip(), CaptureValidation.MAX_TITLE_CODE_POINTS);
    }
    if (snapshotTitle != null && !snapshotTitle.isBlank() && sourceUrl != null) {
      return CaptureValidation.truncateCodePoints(
          snapshotTitle.strip(), CaptureValidation.MAX_TITLE_CODE_POINTS);
    }
    String derived;
    if (kind == CaptureKind.LINK && sourceUrl != null) {
      URI url = URI.create(sourceUrl);
      derived = url.getScheme() + "://" + url.getRawAuthority() + url.getRawPath();
    } else {
      derived =
          rawText
              .lines()
              .map(String::strip)
              .filter(line -> !line.isEmpty())
              .findFirst()
              .orElse(UNTITLED_DISPLAY_TITLE);
    }
    return CaptureValidation.truncateCodePoints(derived, CaptureValidation.MAX_TITLE_CODE_POINTS);
  }
}
