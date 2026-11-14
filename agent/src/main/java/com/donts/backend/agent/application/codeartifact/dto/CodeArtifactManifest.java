package com.donts.backend.agent.application.codeartifact.dto;

import com.donts.backend.asset.api.placement.PlacementPaths;
import com.donts.backend.common.error.*;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.*;
import lombok.Builder;

/**
 * @param artifactId 可选已有作品
 * @param title      标题
 * @param entrypoint 入口工作区相对路径
 * @param runtime    python或node
 * @param templateId 由受理任务绑定的固定模板，不能任意选择
 * @param files      最多32份声明
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CodeArtifactManifest(
    String artifactId,
    String title,
    String entrypoint,
    String runtime,
    String templateId,
    List<CodeArtifactFile> files) {
  public CodeArtifactManifest {
    if (title == null
        || title.isBlank()
        || title.length() > 200
        || runtime == null
        || CodeRuntime.findByCode(runtime).isEmpty()
        || files == null
        || files.isEmpty()
        || files.size() > 32
        || files.stream().anyMatch(Objects::isNull)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      entrypoint = PlacementPaths.path(entrypoint);
      if (artifactId != null) {
        artifactId = UUID.fromString(artifactId).toString();
      }
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    files = List.copyOf(files);
    Set<String> destinations = new HashSet<>();
    Set<String> paths = new HashSet<>();
    boolean entry = false;
    boolean environment = false;
    for (CodeArtifactFile file : files) {
      if (!destinations.add(file.role().getCode() + "/" + file.relativePath())
          || !paths.add(file.workspacePath())) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      entry |= file.role() == CodeFileRole.SOURCE && file.workspacePath().equals(entrypoint);
      environment |= file.role() == CodeFileRole.ENVIRONMENT;
    }
    if (!entry || !environment) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
