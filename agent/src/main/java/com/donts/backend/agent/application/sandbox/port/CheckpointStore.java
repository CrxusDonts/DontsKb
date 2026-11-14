package com.donts.backend.agent.application.sandbox.port;

import com.donts.backend.agent.application.sandbox.dto.CheckpointView;
import java.util.*;

/**
 * 产品工作区检查点，只存元数据和临时对象引用。
 */
public interface CheckpointStore {
  Optional<CheckpointView> operation(String owner, String task, String operation);

  Optional<CheckpointView> find(String owner, String id);

  Optional<CheckpointView> latest(String owner, String task, long revision);

  void insert(CheckpointView view);

  void save(CheckpointView view);

  List<CheckpointView> expired();

  /**
   * 锁定任务行后重验候选；领取不跨远端I/O。
   */
  boolean claimExpiration(CheckpointView view);

  void deferExpiration(CheckpointView view);
}
