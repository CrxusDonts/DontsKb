package com.donts.backend.agent.infrastructure.persistence.conversation;

import com.donts.backend.agent.application.conversation.port.SearchHandleIndex;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.common.json.JsonUtils;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Repository;

/** 在租约内批量登记命中，不刷新既有引用的来源、最近阅读时间或状态。 */
@Repository
@RequiredArgsConstructor
public class MybatisSearchHandleIndex implements SearchHandleIndex {
  /** 运行中任务的租约与会话锁。 */
  private final TaskFence tasks;

  /** 与正式阅读共用的引用索引。 */
  private final ConversationMapper references;

  @Override
  public Map<WorkRef, String> register(RunLease lease, Map<WorkRef, String> titles) {
    return tasks.fenced(
        lease,
        () -> {
          Map<WorkRef, String> result = new HashMap<>();
          for (WorkRefType type : List.of(WorkRefType.DOCUMENT, WorkRefType.CAPTURE)) {
            List<WorkRef> hits =
                titles.keySet().stream().filter(ref -> ref.type() == type).toList();
            if (hits.isEmpty()) {
              continue;
            }
            String owner = lease.ownerId();
            String conversation = lease.conversationId();
            String code = type.getCode();
            references.lockReferenceHandleScope(owner, conversation, code);
            List<String> keys = hits.stream().map(WorkRef::objectKey).toList();
            Map<String, String> existing = new HashMap<>();
            for (ConversationReferenceRow row :
                references.matchSearchReferences(owner, conversation, code, keys)) {
              existing.put(row.objectKey(), row.shortHandle());
            }
            String prefix = type.getHandlePrefix();
            int next =
                existing.size() == hits.size()
                    ? 0
                    : references.maxReferenceHandleNumber(
                        owner, conversation, code, "^" + prefix + "[0-9]+$");
            List<ConversationReferenceRow> created = new ArrayList<>();
            for (WorkRef ref : hits) {
              String handle = existing.get(ref.objectKey());
              if (handle == null) {
                handle = prefix + (++next);
                ConversationReferenceRow row =
                    ConversationReferenceRow.builder()
                        .id(UUID.randomUUID().toString())
                        .ownerId(owner)
                        .conversationId(conversation)
                        .refType(code)
                        .objectKey(ref.objectKey())
                        .sourceTaskId(lease.taskId())
                        .goalRevision(lease.goalRevision())
                        .title(StringUtils.defaultIfBlank(titles.get(ref), handle))
                        .refJson(JsonUtils.toJson(ref))
                        .shortHandle(handle)
                        .build();
                created.add(row);
              }
              result.put(ref, handle);
            }
            if (!created.isEmpty()) {
              references.insertSearchReferences(created);
            }
          }
          return result;
        });
  }
}
