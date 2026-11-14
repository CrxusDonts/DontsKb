package com.donts.backend.knowledge.api;

import com.donts.backend.knowledge.api.draft.DraftOperations;
import com.donts.backend.knowledge.api.draft.DraftResult;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.util.Map;

/**
 * 准备模型草稿但不写入文档；最终保存时仍校验正文和资源。
 */
public interface KnowledgeDraftApi {
  DraftResult prepare(String owner, String operation, String format, Object body);

  /** 仅用于展开已核实的作品引用；输入的 UTF-8 JSON 不得超过 8 MiB，仍须校验正文和资源归属。 */
  DraftResult prepareExpanded(String owner, String operation, String format, Object body);

  /** 已核实任务内作品展开后的操作；原始工具输入仍限64KiB。 */
  DraftOperations operationsExpanded(
      String owner, String operation, Object input, DocumentContent base);

  DraftOperations operations(String operation, Object input);

  DraftOperations operations(String owner, String operation, Object input, DocumentContent base);

  Map<String, Object> capabilities();

  Map<String, Object> capabilities(String family);
}
