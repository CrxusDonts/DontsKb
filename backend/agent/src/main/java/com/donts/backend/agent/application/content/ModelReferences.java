package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.content.port.ModelReferenceStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Objects;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 不透明版本引用的生成与隔离校验；所有访问仍需执行任务围栏。 */
@Component
@RequiredArgsConstructor
public class ModelReferences {
  /** 协作依赖 store。 */
  private final ModelReferenceStore store;

  /** 协作依赖 tasks。 */
  private final TaskFence tasks;

  /** 在当前任务围栏内为指定对象版本签发不透明引用，防止跨任务或过期版本误用。 */
  public ModelReference issue(
      RunLease lease, String kind, String objectId, int version, String digest) {
    // 1. 在租约围栏内写入版本引用并回查摘要一致性，避免并发冲突写入脏引用。
    return tasks.fenced(
        lease,
        () -> {
          ModelReference reference =
              ModelReference.builder()
                  .ref(UUID.randomUUID().toString())
                  .kind(kind)
                  .ownerId(lease.ownerId())
                  .taskId(lease.taskId())
                  .goalRevision(lease.goalRevision())
                  .objectId(objectId)
                  .version(version)
                  .digest(digest)
                  .build();
          ModelReference saved = store.insert(reference);
          if (!Objects.equals(saved.digest(), digest)) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          return saved;
        });
  }

  /** 在当前任务围栏内按账号、任务、目标修订和对象类型严格解析不透明引用。 */
  public ModelReference resolve(RunLease lease, String ref, String kind) {
    // 1. 仅允许解析属于当前账号、当前任务与当前目标修订且类型一致的引用。
    return tasks.fenced(
        lease,
        () -> {
          ModelReference reference =
              store.find(ref).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
          if (!Objects.equals(reference.ownerId(), lease.ownerId())
              || !Objects.equals(reference.taskId(), lease.taskId())
              || reference.goalRevision() != lease.goalRevision()
              || !Objects.equals(reference.kind(), kind)) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
          }
          return reference;
        });
  }
}
