package com.donts.backend.agent.application.model;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileCommand;
import com.donts.backend.agent.application.model.dto.ModelProviderRecord;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Set;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

/** 模型配置命令、执行选项与协议能力兼容性的纯校验协作者。 */
final class ModelProfileValidator {
  /** 显式指定输出上限时的来源标记。 */
  private static final String SOURCE_EXPLICIT = "explicit";

  /** Gemini 原生协议允许的模型名格式正则。 */
  private static final String GEMINI_MODEL_NAME_REGEX = "[A-Za-z0-9_-][A-Za-z0-9._-]*";

  private ModelProfileValidator() {}

  /**
   * 校验模型配置命令的基础身份字段与思考强度语法。
   *
   * @param command 待校验的模型配置命令
   */
  static void validateCommand(ModelProfileCommand command) {
    validateIdentity(command);
    validateEffortSyntax(command);
  }

  /**
   * 构造经过合法性检查的模型执行选项。
   *
   * @param command 模型配置命令
   * @param normalizedEffort 规范化后的默认思考强度，可为空
   * @return 不可变模型执行选项
   */
  static ModelExecutionOptions buildExecutionOptions(
      ModelProfileCommand command, String normalizedEffort) {
    ModelExecutionOptions defaults = ModelExecutionOptions.defaults();
    Integer requested = command.maxOutputTokens();
    int output =
        requested == null
            ? ModelOutputLimitPolicy.clampToContextWindow(
                ModelOutputLimitPolicy.defaultMaxOutputTokens(command.modelName()),
                command.contextWindowTokens())
            : requested;
    String source = requested == null ? defaults.outputCapSource() : SOURCE_EXPLICIT;
    int timeout =
        command.requestTimeoutSeconds() == null
            ? defaults.requestTimeoutSeconds()
            : command.requestTimeoutSeconds();
    try {
      return new ModelExecutionOptions(
          normalizedEffort, output, timeout, source, command.contextWindowTokens());
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /**
   * 解析新建模型配置时的推理摘要默认开关：显式传值优先，否则仅对支持思考的 Gemini 模型自动开启。
   *
   * @param provider 目标模型服务商记录
   * @param command 新建模型配置命令
   * @return 生效的推理摘要开关
   */
  static boolean resolveCreateReasoningSummary(
      ModelProviderRecord provider, ModelProfileCommand command) {
    if (command.reasoningSummary() != null) {
      return command.reasoningSummary();
    }
    if (!ModelReasoningEffortPolicy.API_STYLE_GEMINI.equals(provider.apiStyle())) {
      return false;
    }
    String modelName = command.modelName().strip();
    return ModelReasoningEffortPolicy.geminiThinkingMode(modelName)
        != ModelReasoningEffortPolicy.GeminiThinkingMode.UNSUPPORTED;
  }

  /**
   * 按既有服务商协议风格校验更新命令中的思考强度与推理摘要选项。
   *
   * @param provider 关联服务商记录
   * @param command 模型更新命令
   * @return 规范化后的思考强度与三级解析结果
   */
  static ValidatedEffortOptions validateProviderOptions(
      ModelProviderRecord provider, ModelProfileCommand command) {
    return validateModelOptions(
        provider.apiStyle(),
        command.modelName().strip(),
        Boolean.TRUE.equals(command.reasoningSummary()),
        command.reasoningEffort(),
        command.supportedEfforts());
  }

  /**
   * 校验模型名、推理摘要开关、显式支持档位与默认思考强度是否与目标协议及模型族能力兼容。
   *
   * @param apiStyle 服务商协议风格（responses | gemini）
   * @param modelName 已去除首尾空白的模型名称
   * @param reasoningSummary 是否开启推理摘要
   * @param rawReasoningEffort 可选默认思考强度
   * @param rawSupportedEfforts 可选用户显式声明的支持档位集合
   * @return 规范化后的配置档位、默认思考强度与三级解析结果
   */
  static ValidatedEffortOptions validateModelOptions(
      String apiStyle,
      String modelName,
      boolean reasoningSummary,
      String rawReasoningEffort,
      Collection<String> rawSupportedEfforts) {
    boolean isGemini = ModelReasoningEffortPolicy.API_STYLE_GEMINI.equals(apiStyle);
    if (isGemini && !validGeminiModelName(modelName)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    ModelReasoningEffortPolicy.GeminiThinkingMode geminiMode =
        ModelReasoningEffortPolicy.geminiThinkingMode(modelName);
    if (isGemini
        && reasoningSummary
        && geminiMode == ModelReasoningEffortPolicy.GeminiThinkingMode.UNSUPPORTED) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Set<String> configuredEfforts = new LinkedHashSet<>();
    if (!CollectionUtils.isEmpty(rawSupportedEfforts)) {
      for (String effort : rawSupportedEfforts) {
        if (!ModelReasoningEffortPolicy.isAllowedEffort(apiStyle, modelName, effort)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        configuredEfforts.add(ModelReasoningEffortPolicy.normalizeEffort(effort));
      }
    }
    ModelReasoningEffortPolicy.ResolvedEfforts resolved =
        ModelReasoningEffortPolicy.resolve(apiStyle, modelName, configuredEfforts);
    String defaultEffort = null;
    if (rawReasoningEffort != null) {
      defaultEffort = ModelReasoningEffortPolicy.normalizeEffort(rawReasoningEffort);
      if (defaultEffort.isEmpty() || !resolved.efforts().contains(defaultEffort)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return new ValidatedEffortOptions(Set.copyOf(configuredEfforts), defaultEffort, resolved);
  }

  /**
   * 校验 Gemini 协议模型名格式，阻断路径遍历与非法字符。
   *
   * @param name 待校验模型名
   * @return 符合约束时返回 true
   */
  static boolean validGeminiModelName(String name) {
    return name != null && name.matches(GEMINI_MODEL_NAME_REGEX) && !name.contains("..");
  }

  private static void validateIdentity(ModelProfileCommand command) {
    if (command.baseRevision() == null
        || command.baseRevision() < 0
        || StringUtils.isBlank(command.name())
        || command.name().codePointCount(0, command.name().length()) > 80
        || StringUtils.isBlank(command.modelName())
        || command.modelName().length() > 200
        || command.enabled() == null
        || command.name().codePoints().anyMatch(Character::isISOControl)
        || command.modelName().codePoints().anyMatch(Character::isISOControl)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static void validateEffortSyntax(ModelProfileCommand command) {
    if (command.reasoningEffort() != null
        && !ModelReasoningEffortPolicy.isCanonicalEffort(command.reasoningEffort())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (command.supportedEfforts() != null) {
      for (String effort : command.supportedEfforts()) {
        if (!ModelReasoningEffortPolicy.isCanonicalEffort(effort)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
      }
    }
  }

  /**
   * 模型配置校验完成后的规范化思考强度与三级解析结果。
   *
   * @param configuredEfforts 用户显式声明的规范化思考强度集合
   * @param defaultEffort 规范化后的默认思考强度，未指定时为 null
   * @param resolved 三级策略解析结果
   */
  record ValidatedEffortOptions(
      Set<String> configuredEfforts,
      String defaultEffort,
      ModelReasoningEffortPolicy.ResolvedEfforts resolved) {}
}
