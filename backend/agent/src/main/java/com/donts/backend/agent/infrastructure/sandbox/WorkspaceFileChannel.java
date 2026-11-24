package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.dto.ArchiveRestoreTarget;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceFile;
import com.donts.backend.agent.application.skill.dto.SkillMountTarget;
import io.agentscope.harness.agent.sandbox.SandboxFileTransfer;
import java.util.List;
import java.util.Set;

/**
 * 产品投影入口与普通模型文件写入口分离，root权限仅运行固定准备程序。
 */
interface WorkspaceFileChannel extends SandboxFileTransfer {
  byte[] snapshot() throws Exception;

  /** 远端两轮有界文件扫描；不支持时由调用方重新归档。 */
  default String fingerprint() throws Exception {
    throw new UnsupportedOperationException("Workspace fingerprint unavailable");
  }

  /** 单次远端扫描并在指纹未命中时原子产出工作区 tar；命中已知指纹时 archive 为 null。 */
  default WorkspaceSnapshotOutcome snapshotIfChanged(
      String knownFingerprint, boolean stableDoubleScan) throws Exception {
    if (knownFingerprint != null && knownFingerprint.matches("[0-9a-f]{64}") && stableDoubleScan) {
      try {
        String current = fingerprint();
        if (knownFingerprint.equals(current)) {
          return new WorkspaceSnapshotOutcome(current, null);
        }
      } catch (UnsupportedOperationException ignored) {
        /* 退回完整快照路径。 */
      }
    }
    return new WorkspaceSnapshotOutcome(null, snapshot());
  }

  void projectReadOnly(String relativePath, byte[] bytes) throws Exception;

  /** 批量只读投影；默认逐个委托给单文件投影，支持通道可打包压缩一次性投递。 */
  default void projectReadOnlyBatch(List<WorkspaceFile> files) throws Exception {
    if (files == null || files.isEmpty()) {
      return;
    }
    for (WorkspaceFile file : files) {
      projectReadOnly(file.relativePath(), file.bytes());
    }
  }

  /** 将受控技能包挂载到沙箱只读技能目录，按需裁剪过期技能。 */
  default void mountSkills(
      List<SkillMountTarget> targets, Set<String> keepNames, boolean pruneStale) throws Exception {
    throw new UnsupportedOperationException("Skill mounting unavailable");
  }

  /** 让远端沙箱直接拉取并校验解压工作区归档。 */
  default void restoreArchive(ArchiveRestoreTarget target) throws Exception {
    throw new UnsupportedOperationException("Archive restore unavailable");
  }
}
