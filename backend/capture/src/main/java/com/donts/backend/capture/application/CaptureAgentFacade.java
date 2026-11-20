package com.donts.backend.capture.application;

import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.application.dto.CaptureView;
import com.donts.backend.capture.domain.model.CaptureInput;
import com.donts.backend.capture.domain.model.CaptureSource;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class CaptureAgentFacade implements CaptureAgentApi {
  private final CaptureService captures;

  private static Snapshot snapshot(CaptureView c) {
    if (c.trashedAt() != null) throw new BusinessException(ErrorCode.NOT_FOUND);
    return Snapshot.builder()
        .id(c.id())
        .title(c.displayTitle())
        .text(c.rawText())
        .note(c.note())
        .revision(c.revision())
        .kind(c.kind())
        .sourceUrl(c.sourceUrl())
        .build();
  }

  @Override
  public Note validateNote(String title, String text) {
    CaptureInput.text(text, 20000);
    if (text.isBlank() || CaptureInput.safeSourceUrl(text.strip()))
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    return new Note(CaptureInput.optionalText(title, 300), text);
  }

  @Override
  public Snapshot createNote(String owner, String operationId, Note note) {
    Note checked = validateNote(note.title(), note.text());
    CaptureInput input =
        new CaptureInput(
            operationId,
            checked.text(),
            CaptureSource.AGENT,
            null,
            checked.title(),
            null,
            List.of());
    CaptureView created = captures.create(owner, input);
    return snapshot(created);
  }

  @Override
  public Snapshot read(String owner, String id) {
    CaptureView capture = captures.get(owner, id);
    return snapshot(capture);
  }
}
