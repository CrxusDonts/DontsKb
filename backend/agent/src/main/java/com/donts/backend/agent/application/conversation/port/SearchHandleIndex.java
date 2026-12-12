package com.donts.backend.agent.application.conversation.port;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.WorkRef;
import java.util.Map;

/** 为已鉴权的搜索命中分配会话句柄。此索引只用于定位，不登记已读证据。 */
public interface SearchHandleIndex {
  /** 按传入次序为每个资源修订分配或复用短句柄。 */
  Map<WorkRef, String> register(RunLease lease, Map<WorkRef, String> titles);
}
