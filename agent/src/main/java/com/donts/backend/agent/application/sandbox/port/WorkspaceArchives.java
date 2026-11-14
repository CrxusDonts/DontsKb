package com.donts.backend.agent.application.sandbox.port;

import com.donts.backend.agent.application.sandbox.dto.WorkspaceFile;
import java.util.List;

/**
 * 在任何工作区写入之前验证归档结构及整个解包预算。
 */
public interface WorkspaceArchives {
  List<WorkspaceFile> unpack(byte[] archive);
}
