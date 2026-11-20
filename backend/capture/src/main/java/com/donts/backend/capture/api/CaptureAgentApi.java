package com.donts.backend.capture.api;

import lombok.Builder;

/**
 * 个人Agent专用公共边界；只允许新建无链接、无附件的未发布文字条目。
 */
public interface CaptureAgentApi {
  Note validateNote(String title, String text);

  Snapshot createNote(String owner, String operationId, Note note);

  Snapshot read(String owner, String id);

  record Note(String title, String text) {}

  @Builder
  record Snapshot(
      String id,
      String title,
      String text,
      String note,
      long revision,
      String kind,
      String sourceUrl) {
    public Snapshot(String id, String title, String text, String note, long revision) {
      this(id, title, text, note, revision, null, null);
    }
  }
}
