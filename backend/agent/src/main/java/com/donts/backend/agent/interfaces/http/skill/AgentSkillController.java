package com.donts.backend.agent.interfaces.http.skill;

import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.SkillArchiveReader;
import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.AgentSkillSummary;
import com.donts.backend.agent.application.skill.dto.AgentSkillUrlInspection;
import com.donts.backend.agent.application.skill.dto.CreateAgentSkillCommand;
import com.donts.backend.agent.application.skill.dto.UpdateAgentSkillCommand;
import com.donts.backend.agent.interfaces.http.skill.dto.CreateAgentSkillRequest;
import com.donts.backend.agent.interfaces.http.skill.dto.ImportAgentSkillUrlRequest;
import com.donts.backend.agent.interfaces.http.skill.dto.InspectAgentSkillUrlRequest;
import com.donts.backend.agent.interfaces.http.skill.dto.ToggleAgentSkillRequest;
import com.donts.backend.agent.interfaces.http.skill.dto.UpdateAgentSkillRequest;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.http.SecurityHttpHeaders;
import com.donts.backend.identity.api.ExecutionIdentity;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** 标准 Agent Skills 管理与导入 HTTP 接口。 */
@RestController
@RequestMapping("/api/v1/agent/skills")
@RequiredArgsConstructor
public class AgentSkillController {
  /** Agent Skills 应用服务。 */
  private final AgentSkills skills;

  /** 可信当前设备身份。 */
  private final ExecutionIdentity identity;

  @GetMapping
  public ApiResponse<List<AgentSkillSummary>> list(
      @RequestParam(required = false) Boolean enabled,
      @RequestParam(required = false) String q,
      HttpServletResponse response) {
    noStore(response);
    List<AgentSkillSummary> items = skills.list(identity.capture().ownerId(), enabled, q);
    return ApiResponse.success(items);
  }

  @GetMapping("/{id}")
  public ApiResponse<AgentSkillDetail> get(@PathVariable String id, HttpServletResponse response) {
    noStore(response);
    AgentSkillDetail detail = skills.get(identity.capture().ownerId(), id);
    return ApiResponse.success(detail);
  }

  @GetMapping("/{id}/files")
  public ApiResponse<AgentSkillFile> getFile(
      @PathVariable String id, @RequestParam("path") String path, HttpServletResponse response) {
    noStore(response);
    AgentSkillFile file = skills.getFile(identity.capture().ownerId(), id, path);
    return ApiResponse.success(file);
  }

  @PostMapping
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<AgentSkillDetail> create(
      @RequestBody CreateAgentSkillRequest request, HttpServletResponse response) {
    noStore(response);
    if (request == null || request.getSkillMd() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    CreateAgentSkillCommand command =
        new CreateAgentSkillCommand(request.getSkillMd(), request.getFiles(), request.getEnabled());
    AgentSkillDetail created = skills.create(identity.capture().ownerId(), command);
    return ApiResponse.success(created);
  }

  @PutMapping("/{id}")
  public ApiResponse<AgentSkillDetail> update(
      @PathVariable String id,
      @RequestBody UpdateAgentSkillRequest request,
      HttpServletResponse response) {
    noStore(response);
    if (request == null || request.getBaseRevision() == null || request.getSkillMd() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    UpdateAgentSkillCommand command =
        new UpdateAgentSkillCommand(
            request.getBaseRevision(),
            request.getSkillMd(),
            request.getEnabled(),
            request.getFileUpserts(),
            request.getFileDeletes());
    AgentSkillDetail updated = skills.update(identity.capture().ownerId(), id, command);
    return ApiResponse.success(updated);
  }

  @PatchMapping("/{id}/enabled")
  public ApiResponse<AgentSkillSummary> toggleEnabled(
      @PathVariable String id,
      @RequestBody ToggleAgentSkillRequest request,
      HttpServletResponse response) {
    noStore(response);
    if (request == null || request.enabled() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    AgentSkillSummary summary =
        skills.toggleEnabled(identity.capture().ownerId(), id, request.enabled());
    return ApiResponse.success(summary);
  }

  @DeleteMapping("/{id}")
  public ApiResponse<Void> delete(@PathVariable String id, HttpServletResponse response) {
    noStore(response);
    skills.delete(identity.capture().ownerId(), id);
    return ApiResponse.success(null);
  }

  @PostMapping(value = "/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<AgentSkillDetail> importFile(
      @RequestPart("file") MultipartFile file, HttpServletResponse response) {
    noStore(response);
    if (file == null || file.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (file.getSize() > SkillArchiveReader.MAX_UPLOAD_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    byte[] bytes;
    try {
      bytes = file.getBytes();
    } catch (IOException unreadable) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    AgentSkillDetail imported =
        skills.importFile(identity.capture().ownerId(), file.getOriginalFilename(), bytes);
    return ApiResponse.success(imported);
  }

  @PostMapping("/inspect-url")
  public ApiResponse<AgentSkillUrlInspection> inspectUrl(
      @RequestBody InspectAgentSkillUrlRequest request, HttpServletResponse response) {
    noStore(response);
    if (request == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    AgentSkillUrlInspection inspected =
        skills.inspectUrl(identity.capture().ownerId(), request.url());
    return ApiResponse.success(inspected);
  }

  @PostMapping("/import-url")
  @ResponseStatus(HttpStatus.CREATED)
  public ApiResponse<AgentSkillDetail> importUrl(
      @RequestBody ImportAgentSkillUrlRequest request, HttpServletResponse response) {
    noStore(response);
    if (request == null || request.getUrl() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    AgentSkillDetail imported =
        skills.importUrl(identity.capture().ownerId(), request.getUrl(), request.getSkillPath());
    return ApiResponse.success(imported);
  }

  private static void noStore(HttpServletResponse response) {
    response.setHeader(HttpHeaders.CACHE_CONTROL, SecurityHttpHeaders.CACHE_CONTROL_NO_STORE);
  }
}
