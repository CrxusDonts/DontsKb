package com.donts.backend.capture.domain.model;

import java.util.List;
import java.util.Objects;

/**
 * 完整时间线读取结果。
 *
 * @param capture 卡片主体，含附件和标签
 * @param entries 按创建时刻和标识升序排列的全部追记
 */
public record CaptureWithEntries(Capture capture, List<CaptureEntry> entries) {
  public CaptureWithEntries {
    Objects.requireNonNull(capture);
    entries = List.copyOf(entries);
  }
}
