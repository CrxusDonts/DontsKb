package com.donts.backend.agent.application.systemtools;

import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optBool;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optLong;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optRawString;
import static com.donts.backend.agent.application.systemtools.SystemActionToolSupport.optString;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.SystemActionDetail;
import com.donts.backend.agent.application.approval.dto.SystemActionPayload;
import com.donts.backend.agent.application.approval.port.SystemActionExecutor;
import com.donts.backend.agent.application.skill.AgentSkills;
import com.donts.backend.agent.application.skill.dto.AgentSkillDetail;
import com.donts.backend.agent.application.skill.dto.CreateAgentSkillCommand;
import com.donts.backend.agent.application.skill.dto.UpdateAgentSkillCommand;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.AccountPreferencesApi;
import com.donts.backend.identity.api.AccountPreferencesApi.PreferencesUpdate;
import com.donts.backend.identity.api.AccountPreferencesApi.PreferencesView;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 工作区领域的 {@code system_action} 提案执行器（仅限外观偏好与自定义技能保存）。 */
@Component
@RequiredArgsConstructor
public class WorkspaceSystemActionExecutor implements SystemActionExecutor {
  /** 账号外观偏好公开接口。 */
  private final AccountPreferencesApi accountPreferences;

  /** Agent 技能管理服务。 */
  private final AgentSkills agentSkills;

  @Override
  public String domain() {
    return SystemActionDetail.DOMAIN_WORKSPACE;
  }

  @Override
  public OperationReceipt execute(String ownerId, String proposalId, SystemActionPayload payload) {
    String action = payload.detail().action();
    Map<String, Object> params = payload.parameters();
    return switch (action) {
      case WorkspaceToolHandler.ACTION_PREFERENCES_UPDATE -> {
        PreferencesUpdate update =
            new PreferencesUpdate(
                optString(params, SystemActionFields.THEME),
                optString(params, SystemActionFields.DOCUMENT_FONT),
                optString(params, SystemActionFields.DOCUMENT_WIDTH));
        PreferencesView saved = accountPreferences.updatePreferences(ownerId, update);
        yield SystemActionToolSupport.receipt("account-preferences", proposalId, 1L, saved);
      }
      case WorkspaceToolHandler.ACTION_SKILL_SAVE -> {
        String skillId = optString(params, SystemActionFields.SKILL_ID);
        String skillMd = optRawString(params, SystemActionFields.SKILL_MD);
        Boolean enabled = optBool(params, SystemActionFields.ENABLED);
        if (skillId == null) {
          AgentSkillDetail created =
              agentSkills.create(ownerId, new CreateAgentSkillCommand(skillMd, List.of(), enabled));
          yield SystemActionToolSupport.receipt(
              created.id(), proposalId, created.revision(), created.summary());
        }
        Long baseRevision = optLong(params, SystemActionFields.BASE_REVISION);
        if (baseRevision == null || baseRevision < 1) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        AgentSkillDetail updated =
            agentSkills.update(
                ownerId,
                skillId,
                new UpdateAgentSkillCommand(baseRevision, skillMd, enabled, List.of(), List.of()));
        yield SystemActionToolSupport.receipt(
            updated.id(), proposalId, updated.revision(), updated.summary());
      }
      default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    };
  }
}
