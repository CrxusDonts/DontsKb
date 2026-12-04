package com.donts.backend.agent.application.sandbox.port;

import com.donts.backend.agent.application.sandbox.dto.RemoteSandboxRef;
import java.time.Instant;
import java.util.List;

/**
 * 产品核实和终止接口，不以SDK.delete或本地close代替远端证明。
 */
public interface SandboxControl {
  List<RemoteSandboxRef> findCreation(String owner, String credentialVersion, String operation);

  /** 续期并返回已核验的原实例到期时刻。 */
  Instant renew(String owner, String credentialVersion, String remoteId, int timeoutSeconds);

  void kill(String owner, String credentialVersion, String remoteId);
}
