package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.infrastructure.engine.NativeToolFailure;
import io.agentscope.core.message.ToolResultBlock;
import java.util.Map;

/**
 * 读写共用的文档定位。句柄绑定本会话和观察版本，正式访问仍由知识库鉴权。
 *
 * @param documentId 知识库文档标识
 * @param handle 本会话文档句柄，直接指定文档标识时为空
 * @param revision 句柄所对应的文档修订，未绑定时为 0
 */
record DocumentLocator(String documentId, String handle, long revision) {
  static Map<String, Object> schema() {
    return ToolSchemas.described(ToolSchemas.string(), "本会话 d1 等文档句柄，或已知文档 ID");
  }

  static DocumentLocator resolve(ConversationDocumentReads reads, RunLease lease, String value) {
    if (!value.matches("[a-z][0-9]+")) {
      return new DocumentLocator(value, null, 0L);
    }
    DocumentRef ref = reads == null ? null : reads.resolve(lease, value).orElse(null);
    return ref == null ? null : new DocumentLocator(ref.documentId(), value, ref.revision());
  }

  boolean matchesRevision(long current) {
    return revision == 0 || revision == current;
  }

  static ToolResultBlock unknown(String callId, String tool) {
    return NativeToolFailure.ERROR.result(callId, tool, "not_found", "本会话没有此文档句柄，请先搜索。");
  }

  static ToolResultBlock conflict(String callId, String tool) {
    return NativeToolFailure.ERROR.result(
        callId, tool, "revision_conflict", "文档句柄与版本不符，请重新搜索并读取当前版本。");
  }
}
