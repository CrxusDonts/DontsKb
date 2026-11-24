package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.capture.api.CaptureAgentApi.Note;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 新建收集条目提案的强类型内容封装。
 *
 * @param note 待写入收集箱的不可变条目内容
 */
public record CaptureNoteContent(Note note) implements ProposalContent {
  public CaptureNoteContent {
    if (note == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  @Override
  public ProposalKind kind() {
    return ProposalKind.CAPTURE_NOTE;
  }
}
