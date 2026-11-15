package com.donts.backend.agent.application.content.artifact;

import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 将模型的版本引用编译为当前目标中已核实作品身份。 */
@Component
@RequiredArgsConstructor
public class ModelArtifactReferences {
  /** 协作依赖 references。 */
  private final ModelReferences references;

  /** 协作依赖 artifacts。 */
  private final DocumentArtifacts artifacts;

  public Object resolve(ExecutionLease lease, Object input) {
    if (input instanceof List<?> list) {
      return list.stream().map(item -> resolve(lease, item)).toList();
    }
    if (!(input instanceof Map<?, ?> map)) {
      return input;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    boolean placeholder =
        "artifact".equals(map.get("type")) || "replace_artifact".equals(map.get("type"));
    if (placeholder) {
      if (map.containsKey("artifactId")
          || !(map.get("artifactRef") instanceof String ref)
          || ref.isBlank()) {
        throw invalid();
      }
      ModelReference resolved;
      try {
        resolved = references.resolve(lease, ref, "artifact");
      } catch (BusinessException failure) {
        if (failure.getCode() != ErrorCode.NOT_FOUND) {
          throw failure;
        }
        throw invalid();
      }
      DocumentArtifact artifact =
          artifacts.ready(lease).stream()
              .filter(
                  a ->
                      a.id().equals(resolved.objectId())
                          && a.version() == resolved.version()
                          && Objects.equals(a.sourceHash(), resolved.digest())
                          && a.state() == ArtifactState.READY)
              .findFirst()
              .orElseThrow(ModelArtifactReferences::invalid);
      result.put("artifactId", artifact.id());
    }
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      if (!(entry.getKey() instanceof String key)) {
        throw invalid();
      }
      if (placeholder && key.equals("artifactRef")) {
        continue;
      }
      result.put(key, resolve(lease, entry.getValue()));
    }
    return result;
  }

  private static ArtifactSourceException invalid() {
    return new ArtifactSourceException(
        new DraftIssue(
            "stale_reference", "/artifactRef", "只可引用当前目标的 READY 作品精确版本。", null, Map.of()));
  }
}
