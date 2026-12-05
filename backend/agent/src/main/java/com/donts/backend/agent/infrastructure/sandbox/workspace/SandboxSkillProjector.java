package com.donts.backend.agent.infrastructure.sandbox.workspace;

import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.skill.dto.SkillMountTarget;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 在 E2B 沙箱打开与技能访问时，将内置、显式指定及已激活的 Agent Skills 只读挂载到 skills/<name>/。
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

  /**
   * 沙箱打开时初始挂载显式指定（pinned）以及已激活（activated）且包含附带文件的技能，按需清理残留目录。
   *
   * @param lease 当前运行租约
   * @param session 已打开的沙箱会话
   * @param frozen 准入时冻结的技能清单
   * @param activatedSkillNames 持久化或本轮已激活的技能名称集合
   * @return 实际已挂载进沙箱的技能名称集合
   * @throws Exception 远端挂载失败时抛出
   */
  public Set<String> projectInitial(
      RunLease lease,
      E2bRunSession session,
      List<FrozenSkill> frozen,
      Set<String> activatedSkillNames)
      throws Exception {
    return projectInitial(lease, session, frozen, activatedSkillNames, !session.isReused());
  }

  /**
   * 沙箱打开时初始挂载显式指定（pinned）以及已激活（activated）且包含附带文件的技能。
   * 未激活的内置技能不预挂载，热复用沙箱（{@code pruneStale == false}）不误删既有技能目录。
   *
   * @param lease 当前运行租约
   * @param session 已打开的沙箱会话
   * @param frozen 准入时冻结的技能清单
   * @param activatedSkillNames 持久化或本轮已激活的技能名称集合
   * @param pruneStale 是否清理不在本次集合内的残留目录（冷启为 true，热复用为 false）
   * @return 实际已挂载进沙箱的技能名称集合
   * @throws Exception 远端挂载失败时抛出
   */
  public Set<String> projectInitial(
      RunLease lease,
      E2bRunSession session,
      List<FrozenSkill> frozen,
      Set<String> activatedSkillNames,
      boolean pruneStale)
      throws Exception {
    List<FrozenSkill> selected = new ArrayList<>();
    if (frozen != null) {
      for (FrozenSkill item : frozen) {
        if (item != null
            && item.hasFiles()
            && (item.pinned()
                || (activatedSkillNames != null && activatedSkillNames.contains(item.name())))) {
          selected.add(item);
        }
      }
    }
    if (selected.isEmpty()) {
      if (pruneStale) {
        session.sandbox().mountSkills(List.of(), Set.of(), true);
      }
      return Set.of();
    }
    int fileCount = 0;
    long totalBytes = 0L;
    for (FrozenSkill item : selected) {
      List<String> filePaths = skills.listRuntimeFiles(lease.ownerId(), item);
      long skillBytes = skills.runtimeByteSize(lease.ownerId(), item);
      fileCount += filePaths.size();
      totalBytes += skillBytes;
      checkBudget(fileCount, totalBytes);
    }
    boolean allowInternet = session.sandbox().allowInternet();
    List<SkillMountTarget> targets = new ArrayList<>(selected.size());
    Set<String> keepNames = new LinkedHashSet<>();
    for (FrozenSkill item : selected) {
      Optional<SkillMountTarget> target =
          skills.resolveSandboxMountTarget(lease.ownerId(), item, allowInternet);
      if (target.isPresent()) {
        targets.add(target.get());
        keepNames.add(target.get().name());
      }
    }
    session.sandbox().mountSkills(List.copyOf(targets), Set.copyOf(keepNames), pruneStale);
    return Set.copyOf(keepNames);
  }

  /** 在已打开的活跃沙箱中按需补充挂载单个已激活技能（不清理已有技能）。 */
  public void mountSingle(RunLease lease, E2bRunSession session, FrozenSkill target)
      throws Exception {
    if (target == null || !target.hasFiles()) {
      return;
    }
    List<String> filePaths = skills.listRuntimeFiles(lease.ownerId(), target);
    long skillBytes = skills.runtimeByteSize(lease.ownerId(), target);
    checkBudget(filePaths.size(), skillBytes);
    Optional<SkillMountTarget> mountTarget =
        skills.resolveSandboxMountTarget(
            lease.ownerId(), target, session.sandbox().allowInternet());
    if (mountTarget.isEmpty()) {
      return;
    }
    SkillMountTarget resolved = mountTarget.get();
    session.sandbox().mountSkills(List.of(resolved), Set.of(resolved.name()), false);
  }

  /** 兼容入口：仅挂载内置与显式指定技能并清理过期目录。 */
  public void project(RunLease lease, E2bRunSession session, List<FrozenSkill> frozen)
      throws Exception {
    projectInitial(lease, session, frozen, Set.of());
  }

  private static void checkBudget(int fileCount, long totalBytes) {
    if (fileCount > MAX_PROJECTED_FILES || totalBytes > MAX_PROJECTED_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
  }
}
