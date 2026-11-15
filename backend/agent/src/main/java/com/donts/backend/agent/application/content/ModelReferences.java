package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.content.port.ModelReferenceStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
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

  public ModelReference issue(
      ExecutionLease lease, String kind, String objectId, int version, String digest) {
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

  public ModelReference resolve(ExecutionLease lease, String ref, String kind) {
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
