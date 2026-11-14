package com.donts.backend.agent.infrastructure.sandbox.workspace;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeskill.CodeSkills;
import com.donts.backend.agent.application.codeskill.dto.CodeSkillView;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.sandbox.PersonalCodeSkillRepository;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.*;
import io.agentscope.core.skill.repository.AgentSkillRepository;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/**
 * 从明确发布的不可变版本投影只读代码，不扫描宿主机或任意附件。
 */
@Component
@RequiredArgsConstructor
public class SandboxSkills {
  /**
   * 当前owner发布与撤销决议。
   */
  private final CodeSkills skills;

  /**
   * 固定版本读取。
   */
  private final CodeArtifacts artifacts;

  /**
   * 附件模块可能被普通问答关闭。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 当前任务已冻结的环境，用于过滤技能目录。
   */
  private final SandboxStore inputs;

  public List<CodeSkillView> freeze(ExecutionLease lease) {
    String template = inputs.template(lease.ownerId(), lease.taskId());
    return skills.active(lease.ownerId()).stream()
        .filter(skill -> Objects.equals(template, skill.templateId()))
        .toList();
  }

  public List<CodeSkillView> project(
      ExecutionLease lease, E2bRunSession session, List<CodeSkillView> frozen) throws Exception {
    List<CodeSkillView> bound =
        skills.bind(lease, session.getRun().id(), session.getRun().templateId(), frozen);
    long size = 0;
    int count = 0;
    for (CodeSkillView skill : bound) {
      CodeArtifactVersion version = artifacts.get(lease.ownerId(), skill.artifact());
      for (CodeArtifactFile file : version.files()) {
        if (file.role() == CodeFileRole.OUTPUTS) {
          continue;
        }
        if (++count > 640) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
        AssetApi api = assets.getIfAvailable();
        if (api == null) {
          throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
        }
        byte[] bytes = api.read(lease.ownerId(), file.asset().id()).bytes();
        size += bytes.length;
        if (bytes.length > 6291456
            || size > 33554432
            || !CodeArtifacts.hash(bytes).equals(file.asset().sha256())) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
        skills.authorize(lease.ownerId(), session.getRun().id());
        session
            .sandbox()
            .projectReadOnly("skills/" + skill.name() + "/" + file.workspacePath(), bytes);
      }
    }
    skills.authorize(lease.ownerId(), session.getRun().id());
    return bound;
  }

  public AgentSkillRepository repository(ExecutionLease lease, List<CodeSkillView> frozen) {
    return new PersonalCodeSkillRepository(skills, lease.ownerId(), frozen);
  }

  public void authorize(ExecutionLease lease, E2bRunSession session) {
    skills.authorize(lease.ownerId(), session.getRun().id());
  }
}
