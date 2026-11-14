package com.donts.backend.agent.application.sandbox.port;

import com.donts.backend.agent.application.sandbox.dto.RemoteSandboxRef;
import java.util.List;

/**
 * 产品核实和终止接口，不以SDK.delete或本地close代替远端证明。
 */
public interface SandboxControl {
  List<RemoteSandboxRef> findCreation(String operation);

  void kill(String remoteId);
}
