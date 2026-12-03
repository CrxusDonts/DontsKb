package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.task.dto.DeltaPart;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.StreamDeltaBatch;
import com.donts.backend.agent.application.task.dto.StreamMessagePage;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 任务流式文本、思考片段、消息闭合及有界分页读取的 1-to-1 MyBatis 持久化适配器。
 */
@Repository
public class MybatisTaskStreamStore implements TaskStreamStore {
  /** 流正文片段类型常量。 */
  private static final String PART_TEXT = "text";

  /** 流思考片段类型常量。 */
  private static final String PART_THINKING = "thinking";

  /** 单批次流片段 UTF-8 字节上限。 */
  private static final int MAX_BATCH_BYTES = 4096;

  /** 单任务思考正文累计 UTF-8 字节上限。 */
  private static final int MAX_THINKING_BYTES = 65536;

  /** 超限后写入的哨兵值，永久停止继续记录思考事件。 */
  private static final int THINKING_EXCEEDED_SENTINEL = 65537;

  /** 流消息与批次专属 Mapper。 */
  private final TaskStreamMapper streams;

  /** 会话行锁与序号查询 Mapper。 */
  private final ConversationMapper conversations;

  /** 任务行查询 Mapper。 */
  private final TaskMapper tasks;

  /** 租约围栏端口。 */
  private final TaskFence fence;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  /** 可选注入的临时对象维护边界。 */
  private final ObjectProvider<AssetMaintenanceApi> temporaryAssets;

  /** 可选注入的私有资产只读查询边界。 */
  private final ObjectProvider<AssetApi> ownedAssets;

  @Autowired
  public MybatisTaskStreamStore(
      TaskStreamMapper streams,
      ConversationMapper conversations,
      TaskMapper tasks,
      TaskFence fence,
      ConversationEvents events,
      ObjectProvider<AssetMaintenanceApi> temporaryAssets,
      ObjectProvider<AssetApi> ownedAssets) {
    this.streams = streams;
    this.conversations = conversations;
    this.tasks = tasks;
    this.fence = fence;
    this.events = events;
    this.temporaryAssets = temporaryAssets;
    this.ownedAssets = ownedAssets;
  }

  @Override
  @Transactional
  public void appendDeltas(RunLease lease, StreamDeltaBatch batch) {
    // 1. 取得会话锁与轻量流围栏，并按批次号执行幂等登记与连续性校验。
    lockStreamFence(lease);
    String hash = streamBatchHash(batch);
    if (streams.insertStreamBatch(lease, batch.batchId(), batch.ordinal(), hash) == 0) {
      StreamBatchRow previous = streams.streamBatch(batch.batchId());
      if (previous == null
          || !previous.ownerId().equals(lease.ownerId())
          || !previous.taskId().equals(lease.taskId())
          || !previous.runId().equals(lease.runId())
          || previous.goalRevision() != lease.goalRevision()
          || previous.ordinal() != batch.ordinal()
          || !previous.inputSha256().equals(hash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return;
    }
    if (streams.previousStreamOrdinal(lease.runId(), batch.ordinal()) != batch.ordinal() - 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 2. 顺序写入每个片段，文本片段归入当前打开流消息，思考片段计入思考字节上限。
    StreamMessageSupport support = new StreamMessageSupport(streams, events);
    int ordinal = 0;
    for (DeltaPart part : batch.parts()) {
      String messageId = PART_TEXT.equals(part.kind()) ? support.current(lease) : null;
      streams.insertStreamSegment(batch.batchId(), ordinal++, messageId, part.kind(), part.text());
      if (messageId != null) {
        support.appendText(lease, messageId, part.text());
      } else {
        appendThinkingInternal(lease, part.text());
      }
    }
  }

  @Override
  @Transactional
  public void delta(RunLease lease, String text) {
    lockStreamFence(lease);
    StreamMessageSupport support = new StreamMessageSupport(streams, events);
    support.appendText(lease, support.current(lease), text);
  }

  @Override
  @Transactional
  public void thinking(RunLease lease, String text) {
    appendThinkingInternal(lease, text);
  }

  @Override
  @Transactional
  public void retryAnswer(RunLease lease) {
    fence.assertActive(lease);
    StreamMessageSupport support = new StreamMessageSupport(streams, events);
    support.close(lease);
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    TaskView view = TaskRow.resolveView(row, temporaryAssets, ownedAssets);
    EventPayload payload = new EventPayload(view, null, null);
    events.append(row, ConversationEventKind.ACTIVITY, payload);
  }

  @Override
  @Transactional
  public void discardAnswer(RunLease lease) {
    lockStreamFence(lease);
    StreamMessageSupport support = new StreamMessageSupport(streams, events);
    support.discard(lease);
  }

  @Override
  @Transactional
  public void closeOpenStream(RunLease lease) {
    fence.assertActive(lease);
    StreamMessageSupport support = new StreamMessageSupport(streams, events);
    support.close(lease);
  }

  @Override
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public StreamMessagePage messagePage(String ownerId, String taskId, String cursor) {
    TaskRow row = requireTask(ownerId, taskId);
    Long sequence = conversations.conversationSequence(ownerId, row.getConversationId());
    if (sequence == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    StreamMessagePages pages = new StreamMessagePages(streams);
    return pages.next(ownerId, taskId, row.getGoalRevision(), sequence, cursor);
  }

  private void appendThinkingInternal(RunLease lease, String text) {
    StreamFenceRow row = lockStreamFence(lease);
    if (text == null || text.isEmpty() || row.thinkingBytes() > MAX_THINKING_BYTES) {
      return;
    }
    long total = row.thinkingBytes() + (long) text.getBytes(StandardCharsets.UTF_8).length;
    streams.updateThinkingBytes(lease.taskId(), (int) Math.min(total, THINKING_EXCEEDED_SENTINEL));
    if (total <= MAX_THINKING_BYTES) {
      EventPayload payload = new EventPayload(null, text, null);
      events.append(row.id(), row.conversationId(), ConversationEventKind.THINKING_DELTA, payload);
    }
  }

  private StreamFenceRow lockStreamFence(RunLease lease) {
    if (conversations.lockConversation(lease.ownerId(), lease.conversationId()) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    StreamFenceRow row = streams.streamFence(lease);
    if (row == null) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    return row;
  }

  private TaskRow requireTask(String ownerId, String taskId) {
    TaskRow row = tasks.task(ownerId, taskId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row;
  }

  private String streamBatchHash(StreamDeltaBatch batch) {
    try {
      UUID.fromString(batch.batchId());
      int size = 0;
      if (batch.ordinal() < 1 || batch.parts().isEmpty()) {
        throw new IllegalArgumentException();
      }
      for (DeltaPart part : batch.parts()) {
        if (!(PART_TEXT.equals(part.kind()) || PART_THINKING.equals(part.kind()))
            || part.text() == null
            || part.text().isEmpty()) {
          throw new IllegalArgumentException();
        }
        size += part.text().getBytes(StandardCharsets.UTF_8).length;
      }
      if (size > MAX_BATCH_BYTES) {
        throw new IllegalArgumentException();
      }
      byte[] encoded = JsonUtils.toJson(batch.parts()).getBytes(StandardCharsets.UTF_8);
      return ContentDigests.sha256(encoded);
    } catch (IllegalArgumentException | NullPointerException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
