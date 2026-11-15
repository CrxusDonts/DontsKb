package com.donts.backend.agent.application.serviceconfig.port;

import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;

public interface ToolServiceCredentials {
  boolean available();

  String encrypt(String owner, ToolServiceProvider provider, String version, String plain);

  String decrypt(String owner, ToolServiceProvider provider, String version, String encrypted);
}
