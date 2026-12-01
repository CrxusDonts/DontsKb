package com.donts.backend.capture.infrastructure.persistence;

import lombok.Getter;
import lombok.Setter;

/**
 * 每张有追记的卡片的末条追记及其追记总数。
 */
@Getter
@Setter
public class CaptureEntrySummaryRow extends CaptureEntryRow {
  /** 卡片追记总数。 */
  private int entryCount;
}
