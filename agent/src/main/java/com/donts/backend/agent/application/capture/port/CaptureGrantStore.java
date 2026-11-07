package com.donts.backend.agent.application.capture.port;

import com.donts.backend.agent.application.capture.dto.CaptureGrantView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.Optional;

public interface CaptureGrantStore {
  List<CaptureGrantView> list(SessionReference session, String conversation);

  CaptureGrantView grant(
      SessionReference session, String conversation, String operation, int seconds);

  void revoke(SessionReference session, String id);

  Optional<String> lockActive(ExecutionLease lease);
}
