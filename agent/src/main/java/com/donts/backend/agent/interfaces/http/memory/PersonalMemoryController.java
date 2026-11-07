package com.donts.backend.agent.interfaces.http.memory;

import com.donts.backend.agent.application.memory.dto.MemorySettings;
import com.donts.backend.agent.application.memory.dto.PersonalMemory;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.interfaces.http.memory.dto.MemoryMutation;
import com.donts.backend.agent.interfaces.http.memory.dto.MemorySettingsMutation;
import com.donts.backend.common.dto.ApiResponse;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/agent")
@RequiredArgsConstructor
public class PersonalMemoryController {
  /**
   * 本人记忆、修订与启用设置的持久化用例边界。
   */
  private final PersonalMemoryStore memories;

  /**
   * 当前可信账号与设备会话，不接受请求自报归属。
   */
  private final ExecutionIdentity identity;

  @GetMapping("/memories")
  public ApiResponse<List<PersonalMemory>> list() {
    return ApiResponse.success(memories.list(identity.capture().ownerId()));
  }

  @PostMapping("/memories")
  public ApiResponse<PersonalMemory> create(@RequestBody MemoryMutation request) {
    return ApiResponse.success(
        memories.save(
            identity.capture().ownerId(),
            request.operationId(),
            null,
            0,
            request.content(),
            request.sourceConversationId()));
  }

  @PatchMapping("/memories/{id}")
  public ApiResponse<PersonalMemory> correct(
      @PathVariable String id, @RequestBody MemoryMutation request) {
    return ApiResponse.success(
        memories.save(
            identity.capture().ownerId(),
            request.operationId(),
            id,
            revision(request),
            request.content(),
            null));
  }

  @DeleteMapping("/memories/{id}")
  public ApiResponse<PersonalMemory> revoke(
      @PathVariable String id, @RequestBody MemoryMutation request) {
    return ApiResponse.success(
        memories.revoke(
            identity.capture().ownerId(), request.operationId(), id, revision(request)));
  }

  @DeleteMapping("/memories")
  public ApiResponse<Integer> clear(@RequestBody MemoryMutation request) {
    return ApiResponse.success(memories.clear(identity.capture().ownerId(), request.operationId()));
  }

  @GetMapping("/memory-settings")
  public ApiResponse<MemorySettings> settings() {
    return ApiResponse.success(memories.settings(identity.capture().ownerId()));
  }

  @PutMapping("/memory-settings")
  public ApiResponse<MemorySettings> settings(@RequestBody MemorySettingsMutation request) {
    return ApiResponse.success(
        memories.settings(
            identity.capture().ownerId(),
            request.operationId(),
            request.baseRevision(),
            request.enabled()));
  }

  private static long revision(MemoryMutation request) {
    if (request.baseRevision() == null || request.baseRevision() < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return request.baseRevision();
  }
}
