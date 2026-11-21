package com.donts.backend.capture.application;

import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.application.dto.CaptureCreateResult;
import com.donts.backend.capture.application.dto.CaptureDetailView;
import com.donts.backend.capture.application.dto.CaptureEntryView;
import com.donts.backend.capture.application.dto.CaptureTagView;
import com.donts.backend.capture.domain.model.CaptureCreationInput;
import com.donts.backend.capture.domain.model.CaptureValidation;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * 个人 Agent 收集工具的公共契约实现，仅暴露只读富快照及安全的纯文字收集条目创建。
 */
@Service
@RequiredArgsConstructor
public class CaptureAgentFacade implements CaptureAgentApi {
  /**
   * 收集命令服务。
   */
  private final CaptureCommandService commands;

  /**
   * 收集查询服务。
   */
  private final CaptureQueryService queries;

  @Override
  public Note validateNote(String title, String text) {
    CaptureValidation.text(text, CaptureValidation.MAX_RAW_TEXT_CODE_POINTS);
    if (text.isBlank() || CaptureValidation.safeSourceUrl(text.strip())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new Note(
        CaptureValidation.optionalText(title, CaptureValidation.MAX_TITLE_CODE_POINTS), text);
  }

  @Override
  public Snapshot createNote(String owner, String operationId, Note note) {
    Note checked = validateNote(note.title(), note.text());
    CaptureCreationInput input =
        CaptureCreationInput.builder()
            .clientOperationId(operationId)
            .rawText(checked.text())
            .sourceUrl(null)
            .title(checked.title())
            .entry(null)
            .tags(List.of())
            .assetIds(List.of())
            .clientSnapshot(null)
            .build();
    CaptureCreateResult created = commands.create(owner, input);
    return toSnapshot(created.capture());
  }

  @Override
  public Snapshot read(String owner, String id) {
    CaptureDetailView detail = queries.get(owner, id);
    return toSnapshot(detail);
  }

  private static Snapshot toSnapshot(CaptureDetailView detail) {
    if (detail.trashedAt() != null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    List<String> entries = detail.entries().stream().map(CaptureEntryView::body).toList();
    String aggregatedNote = entries.isEmpty() ? null : String.join("\n\n", entries);
    List<String> tagNames = detail.tags().stream().map(CaptureTagView::name).toList();
    String summary = detail.enrichment() == null ? null : detail.enrichment().summary();
    String imageCaption = detail.enrichment() == null ? null : detail.enrichment().imageCaption();
    String readableMarkdown =
        detail.snapshot() == null ? null : detail.snapshot().readableMarkdown();
    return Snapshot.builder()
        .id(detail.id())
        .title(detail.displayTitle())
        .text(detail.rawText())
        .note(aggregatedNote)
        .revision(detail.revision())
        .kind(detail.kind())
        .sourceUrl(detail.sourceUrl())
        .summary(summary)
        .imageCaption(imageCaption)
        .readableMarkdown(readableMarkdown)
        .tags(tagNames)
        .entries(entries)
        .build();
  }
}
