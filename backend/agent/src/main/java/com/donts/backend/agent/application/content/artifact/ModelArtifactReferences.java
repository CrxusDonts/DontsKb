package com.donts.backend.agent.application.content.artifact;

import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.artifact.dto.*;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.task.dto.RunLease;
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
  /** 作品引用类型标识。 */
  private static final String KIND_ARTIFACT = "artifact";

  /** 作品引用字段名。 */
  private static final String FIELD_ARTIFACT_REF = "artifactRef";

  /** 作品实体标识字段名。 */
  private static final String FIELD_ARTIFACT_ID = "artifactId";

  /** 协作依赖 references。 */
  private final ModelReferences references;

  /** 协作依赖 artifacts。 */
  private final DocumentArtifacts artifacts;

  /** 递归解析输入结构中的作品引用占位符，将其替换为当前目标下已就绪的作品实体标识。 */
  public Object resolve(RunLease lease, Object input) {
    if (input instanceof List<?> list) {
      return list.stream().map(item -> resolve(lease, item)).toList();
    }
    if (!(input instanceof Map<?, ?> map)) {
      return input;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    boolean placeholder =
        KIND_ARTIFACT.equals(map.get("type")) || "replace_artifact".equals(map.get("type"));
    if (placeholder) {
      // 1. 禁止模型绕过引用直接传入 artifactId，强制校验不透明引用对应的 READY 精确版本。
      if (map.containsKey(FIELD_ARTIFACT_ID)
          || !(map.get(FIELD_ARTIFACT_REF) instanceof String ref)
          || ref.isBlank()) {
        throw invalid();
      }
      ModelReference resolved;
      try {
        resolved = references.resolve(lease, ref, KIND_ARTIFACT);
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
      result.put(FIELD_ARTIFACT_ID, artifact.id());
    }
    // 2. 透传其余字段并移除已被替换的 artifactRef 占位键。
    for (Map.Entry<?, ?> entry : map.entrySet()) {
      if (!(entry.getKey() instanceof String key)) {
        throw invalid();
      }
      if (placeholder && key.equals(FIELD_ARTIFACT_REF)) {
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
