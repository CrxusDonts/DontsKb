package com.donts.backend.agent.interfaces.http.codeskill;

import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactRef;
import com.donts.backend.agent.application.codeskill.CodeSkills;
import com.donts.backend.agent.application.codeskill.dto.*;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.*;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

/**
 * 显式本人技能发布和撤销，不作为模型工具暴露。
 */
@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
public class CodeSkillController {
  /**
   * 发布和撤销技能的用例。
   */
  private final CodeSkills skills;

  /**
   * 当前Bearer身份。
   */
  private final ExecutionIdentity identity;

  @GetMapping("/code-skills")
  public ApiResponse<List<CodeSkillView>> list(@RequestParam(required = false) String name) {
    String owner = identity.capture().ownerId();
    return ApiResponse.success(
        name == null ? skills.active(owner) : skills.named(owner, name).stream().toList());
  }

  @PostMapping("/code-artifacts/{id}/versions/{version}/skill")
  public ApiResponse<CodeSkillView> publish(
      @PathVariable String id, @PathVariable int version, @RequestBody CodeSkillCommand command) {
    String owner = identity.capture().ownerId();
    if (!new CodeArtifactRef(id, version).equals(command.artifact())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ApiResponse.success(skills.publish(owner, command));
  }

  @PostMapping("/code-skills/{id}/revoke")
  public ApiResponse<CodeSkillView> revoke(
      @PathVariable String id, @RequestBody CodeSkillRevoke command) {
    String owner = identity.capture().ownerId();
    return ApiResponse.success(
        skills.revoke(owner, id, command.operationId(), command.baseRevision()));
  }
}
