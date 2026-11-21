package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.task.dto.StreamMessagePage;
import com.donts.backend.agent.application.task.dto.StreamMessageView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Bounded closed-message reads tied to a conversation snapshot. */
final class StreamMessagePages {
  /** 单页最大消息数。 */
  private static final int LIMIT = 8;

  /** 有界消息读取。 */
  private final AgentMapper mapper;

  StreamMessagePages(AgentMapper mapper) {
    this.mapper = mapper;
  }

  StreamMessagePage first(String owner, String task, long goal, long sequence) {
    return page(owner, task, goal, sequence, 0);
  }

  Map<String, StreamMessagePage> firstPages(String owner, List<TaskRow> tasks, long sequence) {
    if (tasks.isEmpty()) {
      return Map.of();
    }
    List<String> taskIds = tasks.stream().map(TaskRow::getId).toList();
    List<TaskStreamMessageRow> rows = mapper.streamMessageFirstPages(owner, taskIds, sequence);
    Map<String, List<StreamMessageRow>> grouped = new LinkedHashMap<>();
    if (rows != null) {
      for (TaskStreamMessageRow row : rows) {
        grouped
            .computeIfAbsent(row.taskId(), ignored -> new ArrayList<>())
            .add(row.toStreamMessageRow());
      }
    }
    Map<String, StreamMessagePage> pages = new LinkedHashMap<>(tasks.size());
    for (TaskRow task : tasks) {
      List<StreamMessageRow> taskRows = grouped.getOrDefault(task.getId(), List.of());
      pages.put(task.getId(), toPage(task.getId(), task.getGoalRevision(), sequence, taskRows));
    }
    return pages;
  }

  StreamMessagePage next(
      String owner, String task, long goal, long currentSequence, String cursor) {
    try {
      String raw = new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8);
      String[] values = raw.split("\\.", -1);
      if (values.length != 4 || !values[0].equals(task)) {
        throw new IllegalArgumentException();
      }
      long cursorGoal = Long.parseLong(values[1]);
      long sequence = Long.parseLong(values[2]);
      long after = Long.parseLong(values[3]);
      if (cursorGoal != goal) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      if (sequence < 0 || sequence > currentSequence || after < 1) {
        throw new IllegalArgumentException();
      }
      return page(owner, task, goal, sequence, after);
    } catch (IllegalArgumentException | NullPointerException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private StreamMessagePage page(String owner, String task, long goal, long sequence, long after) {
    List<StreamMessageRow> rows = mapper.streamMessagePage(owner, task, sequence, after);
    return toPage(task, goal, sequence, rows == null ? List.of() : rows);
  }

  private StreamMessagePage toPage(
      String task, long goal, long sequence, List<StreamMessageRow> rows) {
    List<StreamMessageRow> visible = rows.stream().limit(LIMIT).toList();
    List<StreamMessageView> items =
        visible.stream().map(row -> new StreamMessageView(row.id(), row.content())).toList();
    String next = null;
    if (rows.size() > LIMIT) {
      String raw = task + "." + goal + "." + sequence + "." + visible.getLast().ordinal();
      next =
          Base64.getUrlEncoder()
              .withoutPadding()
              .encodeToString(raw.getBytes(StandardCharsets.UTF_8));
    }
    return new StreamMessagePage(sequence, items, next);
  }
}
