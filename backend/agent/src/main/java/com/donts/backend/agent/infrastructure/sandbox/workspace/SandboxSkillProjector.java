package com.donts.backend.agent.infrastructure.sandbox.workspace;

import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 在 E2B 沙箱打开时，将本次任务冻结的 Agent Skills（SKILL.md 与附带文件）只读投影到 skills/<name>/。
 */
@Component
@RequiredArgsConstructor
public class SandboxSkillProjector {
  /** 单次沙箱投影所有技能合计最多文件数。 */
  public static final int MAX_PROJECTED_FILES = 1000;

  /** 单次沙箱投影所有技能合计最大字节数：24 MiB。 */
  public static final long MAX_PROJECTED_BYTES = 24L * 1024 * 1024;

  /** 技能解析服务。 */
  private final AgentSkills skills;

  /** 将冻结技能的 SKILL.md 与附带文件逐一只读挂载到沙箱工作区 skills/<name>/。 */
  public void project(ExecutionLease lease, E2bRunSession session, List<FrozenSkill> frozen)
      throws Exception {
    if (frozen == null || frozen.isEmpty()) {
      return;
    }
    int fileCount = 0;
    long totalBytes = 0L;
    for (FrozenSkill item : frozen) {
      Optional<AgentSkillDetail> resolved = skills.resolveForRuntime(lease.ownerId(), item);
      if (resolved.isEmpty()) {
        continue;
      }
      AgentSkillDetail detail = resolved.get();
      String prefix = "skills/" + detail.name() + "/";
      byte[] skillMdBytes = detail.skillMd().getBytes(StandardCharsets.UTF_8);
      fileCount++;
      totalBytes += skillMdBytes.length;
      checkBudget(fileCount, totalBytes);
      session.sandbox().projectReadOnly(prefix + "SKILL.md", skillMdBytes);
      for (AgentSkillFile file : detail.files()) {
        byte[] fileBytes = file.content().getBytes(StandardCharsets.UTF_8);
        fileCount++;
        totalBytes += fileBytes.length;
        checkBudget(fileCount, totalBytes);
        session.sandbox().projectReadOnly(prefix + file.path(), fileBytes);
      }
    }
  }

  private static void checkBudget(int fileCount, long totalBytes) {
    if (fileCount > MAX_PROJECTED_FILES || totalBytes > MAX_PROJECTED_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
  }
}
