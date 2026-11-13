package com.donts.backend.knowledge.api;

import com.donts.backend.knowledge.api.draft.DraftOperations;
import com.donts.backend.knowledge.api.draft.DraftResult;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.Map;

/**
 * 模型草稿的无业务写入准备；最终保存仍执行权威原生和资源校验。
 */
public interface KnowledgeDraftApi {
  DraftResult prepare(String owner, String operation, String format, Object body);

  /** 仅供已核实作品引用展开使用；仍执行8MiB权威正文与资源规则。 */
  DraftResult prepareExpanded(String owner, String operation, String format, Object body);

  /** 已核实任务内作品展开后的操作；原始工具输入仍限64KiB。 */
  DraftOperations operationsExpanded(
      String owner, String operation, Object input, DocumentContent base);

  DraftOperations operations(String operation, Object input);

  DraftOperations operations(String owner, String operation, Object input, DocumentContent base);

  Map<String, Object> capabilities();

  Map<String, Object> capabilities(String family);
}
