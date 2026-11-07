package com.donts.backend.capture.application;

import com.donts.backend.capture.api.CaptureAgentApi;
import com.donts.backend.capture.application.dto.CaptureView;
import com.donts.backend.capture.domain.model.*;
import com.donts.backend.common.error.*;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class CaptureAgentFacade implements CaptureAgentApi {
  private final CaptureService captures;

  @Override
  public Note validateNote(String title, String text) {
    CaptureInput.text(text, 20000);
    if (text.isBlank() || CaptureInput.safeSourceUrl(text.strip()))
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    return new Note(CaptureInput.optionalText(title, 300), text);
  }

  @Override
  public Snapshot createNote(String owner, String operationId, Note note) {
    var checked = validateNote(note.title(), note.text());
    return snapshot(
        captures.create(
            owner,
            new CaptureInput(
                operationId,
                checked.text(),
                CaptureSource.AGENT,
                null,
                checked.title(),
                null,
                List.of())));
  }

  @Override
  public Snapshot read(String owner, String id) {
    return snapshot(captures.get(owner, id));
  }

  private static Snapshot snapshot(CaptureView c) {
    if (c.trashedAt() != null) throw new BusinessException(ErrorCode.NOT_FOUND);
    return new Snapshot(c.id(), c.displayTitle(), c.rawText(), c.note(), c.revision());
  }
}
