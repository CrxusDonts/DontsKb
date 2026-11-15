package com.donts.backend.agent.application.serviceconfig.port;

import com.donts.backend.agent.application.serviceconfig.dto.*;
import java.util.Optional;

public interface ToolServiceSettingsStore {
  long lock(String owner, ToolServiceProvider provider);

  Optional<ToolServiceVersion> current(String owner, ToolServiceProvider provider);

  Optional<ToolServiceVersion> version(String owner, ToolServiceProvider provider, String version);

  Optional<ToolServiceReceipt> operation(
      String owner, ToolServiceProvider provider, String operation);

  void save(ToolServiceVersion version, long baseRevision);

  void record(
      String owner, ToolServiceProvider provider, String operation, ToolServiceReceipt receipt);

  Optional<String> taskVersion(String owner, String task, ToolServiceProvider provider);

  void bind(String owner, String task, ToolServiceProvider provider, String version);
}
