package com.donts.backend.capture.infrastructure.persistence;

import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class DuplicateCaptureRow {
  private String id;
  private String kind;
  private String rawText;
  private String sourceUrl;
  private String userTitle;
  private String organizationState;
  private Instant createdAt;
}
