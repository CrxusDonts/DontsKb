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
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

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

  private static long revision(MemoryMutation request) {
    if (request.baseRevision() == null || request.baseRevision() < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return request.baseRevision();
  }

  @GetMapping("/memories")
  public ApiResponse<List<PersonalMemory>> list() {
    SessionReference session = identity.capture();
    List<PersonalMemory> personalMemories = memories.list(session.ownerId());
    return ApiResponse.success(personalMemories);
  }

  @PostMapping("/memories")
  public ApiResponse<PersonalMemory> create(@RequestBody MemoryMutation request) {
    SessionReference session = identity.capture();
    PersonalMemory memory =
        memories.save(
            session.ownerId(),
            request.operationId(),
            null,
            0,
            request.content(),
            request.sourceConversationId());
    return ApiResponse.success(memory);
  }

  @PatchMapping("/memories/{id}")
  public ApiResponse<PersonalMemory> correct(
      @PathVariable String id, @RequestBody MemoryMutation request) {
    SessionReference session = identity.capture();
    PersonalMemory memory =
        memories.save(
            session.ownerId(),
            request.operationId(),
            id,
            revision(request),
            request.content(),
            null);
    return ApiResponse.success(memory);
  }

  @DeleteMapping("/memories/{id}")
  public ApiResponse<PersonalMemory> revoke(
      @PathVariable String id, @RequestBody MemoryMutation request) {
    SessionReference session = identity.capture();
    PersonalMemory memory =
        memories.revoke(session.ownerId(), request.operationId(), id, revision(request));
    return ApiResponse.success(memory);
  }

  @DeleteMapping("/memories")
  public ApiResponse<Integer> clear(@RequestBody MemoryMutation request) {
    SessionReference session = identity.capture();
    Integer removed = memories.clear(session.ownerId(), request.operationId());
    return ApiResponse.success(removed);
  }

  @GetMapping("/memory-settings")
  public ApiResponse<MemorySettings> settings() {
    SessionReference session = identity.capture();
    MemorySettings settings = memories.settings(session.ownerId());
    return ApiResponse.success(settings);
  }

  @PutMapping("/memory-settings")
  public ApiResponse<MemorySettings> settings(@RequestBody MemorySettingsMutation request) {
    SessionReference session = identity.capture();
    MemorySettings settings =
        memories.settings(
            session.ownerId(), request.operationId(), request.baseRevision(), request.enabled());
    return ApiResponse.success(settings);
  }
}
