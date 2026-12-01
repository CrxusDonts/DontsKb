package com.donts.backend.capture.infrastructure.persistence;

import com.donts.backend.capture.api.CaptureTitlesApi;
import com.donts.backend.capture.domain.model.Capture;
import com.donts.backend.capture.domain.model.CaptureKind;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisCaptureTitles implements CaptureTitlesApi {
  private final CaptureMapper captures;

  @Override
  public Map<String, String> displayTitles(String owner, List<String> ids) {
    if (ids.isEmpty()) return Map.of();
    Map<String, String> titles = new HashMap<>();
    for (CaptureTitleRow row : captures.displayTitles(owner, ids)) {
      String title =
          Capture.displayTitle(
              CaptureKind.fromCode(row.kind()),
              row.title(),
              row.rawText(),
              row.sourceUrl(),
              row.snapshotTitle());
      titles.put(row.id(), title);
    }
    return titles;
  }
}
