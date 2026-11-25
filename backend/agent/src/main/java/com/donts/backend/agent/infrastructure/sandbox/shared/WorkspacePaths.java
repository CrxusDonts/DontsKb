package com.donts.backend.agent.infrastructure.sandbox.shared;

import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.asset.api.placement.PlacementPaths;
import java.util.*;

/**
 * 限制工作区根目录和文件路径；校验失败的路径不能交给框架执行。
 */
public final class WorkspacePaths {
  /**
   * 模板预先创建的无宿主挂载目录。
   */
  public static final String ROOT = SandboxFiles.WORKSPACE_ROOT;

  private WorkspacePaths() {}

  public static String relative(String input) {
    if (input == null) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PATH_INVALID);
    }
    String path = input.startsWith(ROOT + "/") ? input.substring(ROOT.length() + 1) : input;
    try {
      path = PlacementPaths.path(path);
    } catch (IllegalArgumentException invalid) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PATH_INVALID);
    }
    for (String segment : path.split("/")) {
      String name = segment.toLowerCase(Locale.ROOT);
      if (name.startsWith(".env")
          || Set.of(".ssh", ".aws", ".npmrc", "id_rsa", "id_ed25519", "agent-model.env")
              .contains(name)) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_SECRET_PATH);
      }
    }
    return path;
  }

  public static String quote(String value) {
    return "'" + value.replace("'", "'\"'\"'") + "'";
  }
}
