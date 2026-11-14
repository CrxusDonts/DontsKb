package com.donts.backend.agent.application.codeskill;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeskill.dto.*;
import com.donts.backend.agent.application.codeskill.port.CodeSkillStore;
import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * 显式个人代码技能的发布、撤销和每次执行前重验；不授予额外执行权限。
 */
@Service
@RequiredArgsConstructor
public class CodeSkills {
  /**
   * 保存技能修订并提供账号范围的短事务。
   */
  private final CodeSkillStore store;

  /**
   * 读取本人已发布的不可变作品版本。
   */
  private final CodeArtifacts artifacts;

  /**
   * 终止使用旧技能版本的沙箱运行。
   */
  private final SandboxRuns runs;

  /**
   * 记录技能变更时间。
   */
  private final Clock clock;

  public static String fingerprint(CodeSkillCommand command) {
    return CodeArtifacts.hash(JsonUtils.toCanonicalJson(command).getBytes(StandardCharsets.UTF_8));
  }

  /**
   * 按本人稳定名称精确读取，包含撤销修订以支持显式重新启用。
   */
  public Optional<CodeSkillView> named(String owner, String name) {
    if (name == null || !name.matches("[a-z][a-z0-9-]{0,62}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return store.named(owner, name);
  }

  public CodeSkillView publish(String owner, CodeSkillCommand command) {
    CodeSkillView result = store.locked(owner, () -> publishLocked(owner, command));
    closePrevious(owner, store.find(owner, result.id()).orElse(result));
    return result;
  }

  private CodeSkillView publishLocked(String owner, CodeSkillCommand command) {
    String hash = fingerprint(command);
    Optional<CodeSkillView> replay = store.replay(owner, command.operationId(), hash);
    if (replay.isPresent()) {
      return replay.get();
    }
    CodeArtifactVersion version = artifacts.get(owner, command.artifact());
    if (!CodeArtifactState.PUBLISHED.getCode().equals(version.state())
        || !version.files().stream()
            .anyMatch(
                f ->
                    f.role() == CodeFileRole.SOURCE
                        && f.workspacePath().equals(command.entrypoint()))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    CodeSkillView previous = store.named(owner, command.name()).orElse(null);
    if ((previous == null ? 0 : previous.revision()) != command.baseRevision()) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if ((previous == null || !CodeSkillStatus.ACTIVE.getCode().equals(previous.status()))
        && store.active(owner).size() >= 20) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    CodeSkillView saved =
        CodeSkillView.builder()
            .id(previous == null ? UUID.randomUUID().toString() : previous.id())
            .name(command.name())
            .description(command.description())
            .artifact(command.artifact())
            .entrypoint(command.entrypoint())
            .parameters(command.parameters())
            .templateId(version.manifest().templateId())
            .status(CodeSkillStatus.ACTIVE.getCode())
            .revision(command.baseRevision() + 1)
            .updatedAt(clock.instant())
            .build();
    store.save(owner, saved);
    store.operation(owner, command.operationId(), hash, saved);
    return saved;
  }

  public CodeSkillView revoke(String owner, String id, String operation, long baseRevision) {
    try {
      UUID.fromString(id);
      UUID.fromString(operation);
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String hash =
        CodeArtifacts.hash(
            JsonUtils.toCanonicalJson(List.of("revoke", id, baseRevision))
                .getBytes(StandardCharsets.UTF_8));
    CodeSkillView result =
        store.locked(
            owner,
            () -> {
              Optional<CodeSkillView> replay = store.replay(owner, operation, hash);
              if (replay.isPresent()) {
                return replay.get();
              }
              CodeSkillView original =
                  store
                      .find(owner, id)
                      .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
              if (baseRevision != original.revision()) {
                throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
              }
              CodeSkillView revoked =
                  original.toBuilder()
                      .status(CodeSkillStatus.REVOKED.getCode())
                      .revision(original.revision() + 1)
                      .updatedAt(clock.instant())
                      .build();
              store.save(owner, revoked);
              store.operation(owner, operation, hash, revoked);
              return revoked;
            });
    closePrevious(owner, store.find(owner, result.id()).orElse(result));
    return result;
  }

  private void closePrevious(String owner, CodeSkillView skill) {
    for (String id : store.runs(owner, skill.id())) {
      Map<String, Long> bound = store.bindings(owner, id);
      if (!CodeSkillStatus.ACTIVE.getCode().equals(skill.status())
          || !Objects.equals(bound.get(skill.id()), skill.revision())) {
        runs.requestClose(owner, id, SandboxFailureCode.CODE_SKILL_REVOKED.getCode());
      }
    }
  }

  public List<CodeSkillView> active(String owner) {
    return store.active(owner);
  }

  public CodeSkillView requireActive(String owner, String id, long revision) {
    CodeSkillView skill =
        store
            .find(owner, id)
            .orElseThrow(() -> new SandboxFailure(SandboxFailureCode.CODE_SKILL_REVOKED));
    if (!CodeSkillStatus.ACTIVE.getCode().equals(skill.status()) || revision != skill.revision()) {
      throw new SandboxFailure(SandboxFailureCode.CODE_SKILL_REVOKED);
    }
    return skill;
  }

  public List<CodeSkillView> bind(
      ExecutionLease lease, String sandboxRun, String template, List<CodeSkillView> frozen) {
    return store.locked(
        lease.ownerId(),
        () -> {
          List<CodeSkillView> skills =
              frozen.stream()
                  .map(s -> requireActive(lease.ownerId(), s.id(), s.revision()))
                  .filter(s -> Objects.equals(template, s.templateId()))
                  .toList();
          for (CodeSkillView skill : skills) {
            store.bind(lease.ownerId(), sandboxRun, skill.id(), skill.revision());
          }
          return skills;
        });
  }

  public List<CodeSkillView> bound(String owner, String sandboxRun) {
    return store.bindings(owner, sandboxRun).entrySet().stream()
        .map(e -> requireActive(owner, e.getKey(), e.getValue()))
        .toList();
  }

  public void authorize(String owner, String sandboxRun) {
    for (Map.Entry<String, Long> bound : store.bindings(owner, sandboxRun).entrySet()) {
      requireActive(owner, bound.getKey(), bound.getValue());
    }
  }
}
