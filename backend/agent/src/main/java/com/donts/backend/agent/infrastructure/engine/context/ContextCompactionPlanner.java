package com.donts.backend.agent.infrastructure.engine.context;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.ImageBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ReasoningInput;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.state.AgentState;
import io.agentscope.harness.agent.memory.compaction.TokenCounterUtil;
import java.util.ArrayList;
import java.util.List;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.springframework.util.CollectionUtils;

/**
 * 上下文压缩的纯算法与状态重构协作者：负责系统消息分离、原子轮次切分、切分点选择、Token 估算、内联图片裁剪及 {@link AgentState} 原地写回。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class ContextCompactionPlanner {
  /**
   * 主动压缩最少保留的尾部原子单元数。
   */
  static final int PROACTIVE_MIN_TAIL_UNITS = 2;

  /**
   * 主动压缩要求的最少可压缩前缀原子单元数。
   */
  static final int PROACTIVE_MIN_PREFIX_UNITS = 2;

  /**
   * 应急压缩最少保留的尾部原子单元数。
   */
  static final int EMERGENCY_MIN_TAIL_UNITS = 1;

  /**
   * 应急压缩要求的最少可压缩前缀原子单元数。
   */
  static final int EMERGENCY_MIN_PREFIX_UNITS = 1;

  /**
   * 压缩交接消息前缀标记。
   */
  private static final String HANDOFF_PREFIX = "【已自动压缩的较早执行上下文摘要】\n";

  /**
   * 从消息序列中分离首位系统提示词、内部系统消息与可按轮次切分的对话消息。
   *
   * @param messages 推理输入消息列表
   * @return 拆分后的三段消息结构
   */
  static SplitMessages splitMessages(List<Msg> messages) {
    Msg leadingSystem = null;
    int start = 0;
    if (!CollectionUtils.isEmpty(messages) && messages.getFirst().getRole() == MsgRole.SYSTEM) {
      leadingSystem = messages.getFirst();
      start = 1;
    }
    List<Msg> internalSystems = new ArrayList<>();
    List<Msg> turns = new ArrayList<>();
    for (int i = start; i < messages.size(); i++) {
      Msg message = messages.get(i);
      if (message.getRole() == MsgRole.SYSTEM) {
        internalSystems.add(message);
      } else {
        turns.add(message);
      }
    }
    return new SplitMessages(leadingSystem, List.copyOf(internalSystems), List.copyOf(turns));
  }

  /**
   * 将非系统消息切分为不可拆分的原子轮次单元：含 {@code ToolUseBlock} 的助手消息与其紧随全部工具返回打包在同一单元内。
   *
   * @param messages 非系统历史消息序列
   * @return 按原顺序排列的原子轮次单元列表
   */
  static List<List<Msg>> partitionAtomicTurns(List<Msg> messages) {
    List<List<Msg>> units = new ArrayList<>();
    int index = 0;
    while (index < messages.size()) {
      Msg current = messages.get(index);
      if (current.getRole() == MsgRole.ASSISTANT && hasToolUse(current)) {
        List<Msg> unit = new ArrayList<>();
        unit.add(current);
        index++;
        while (index < messages.size() && isToolResultMessage(messages.get(index))) {
          unit.add(messages.get(index));
          index++;
        }
        units.add(List.copyOf(unit));
      } else if (isToolResultMessage(current)) {
        if (units.isEmpty()) {
          units.add(List.of(current));
        } else {
          List<Msg> merged = new ArrayList<>(units.getLast());
          merged.add(current);
          units.set(units.size() - 1, List.copyOf(merged));
        }
        index++;
      } else {
        units.add(List.of(current));
        index++;
      }
    }
    return List.copyOf(units);
  }

  /**
   * 按最少保留尾部、最少前缀单元与尾部 Token 预算选择前缀压缩切分下标。
   *
   * @param units 原子轮次单元列表
   * @param minTailUnits 尾部至少保留的单元数
   * @param minPrefixUnits 前缀至少压缩的单元数
   * @param tailTokenBudget 尾部扩展保留的 Token 预算，小于等于 0 表示仅保留最小尾部
   * @return 可压缩前缀的结束下标（开区间），不足时返回 0
   */
  static int selectSplitIndex(
      List<List<Msg>> units, int minTailUnits, int minPrefixUnits, int tailTokenBudget) {
    if (units.size() < minTailUnits + minPrefixUnits) {
      return 0;
    }
    int kept = minTailUnits;
    int tailTokens = 0;
    for (int i = units.size() - minTailUnits; i < units.size(); i++) {
      tailTokens += TokenCounterUtil.calculateToken(units.get(i));
    }
    if (tailTokenBudget > 0) {
      while (units.size() - kept > minPrefixUnits) {
        List<Msg> candidate = units.get(units.size() - kept - 1);
        int candidateTokens = TokenCounterUtil.calculateToken(candidate);
        if (tailTokens + candidateTokens > tailTokenBudget) {
          break;
        }
        tailTokens += candidateTokens;
        kept++;
      }
    }
    return units.size() - kept;
  }

  /**
   * 仅执行内联图片上限裁剪并原地更新 {@link AgentState}。
   *
   * @param state 当前代理运行状态，可为空
   * @param input 原始推理输入
   * @param split 已拆分的消息结构
   * @return 裁剪历史图片后的推理输入
   */
  static ReasoningInput applyInlineImageBound(
      AgentState state, ReasoningInput input, SplitMessages split) {
    List<Msg> boundedTurns =
        pruneExcessInlineImages(split.turns(), ContextCompactionMiddleware.MAX_INLINE_IMAGES);
    List<Msg> compactedContext = new ArrayList<>();
    compactedContext.addAll(split.internalSystems());
    compactedContext.addAll(boundedTurns);
    writeContextInPlace(state, compactedContext);
    List<Msg> rebuiltMessages = rebuildMessages(split.leadingSystem(), compactedContext);
    return new ReasoningInput(rebuiltMessages, input.tools(), input.options());
  }

  /**
   * 将摘要交接消息与裁剪历史图片后的尾部轮次拼装为新上下文，原地写回 {@link AgentState} 并估算压缩后 Token 数。
   *
   * @param state 当前代理运行状态，可为空
   * @param input 原始推理输入
   * @param split 原始消息拆分结构
   * @param units 原子轮次单元列表
   * @param splitIndex 前缀切分下标
   * @param schemaTokens 工具 Schema 估算 Token 数
   * @param summaryText 摘要模型生成的交接正文
   * @return 写回后的推理输入与压缩后估算 Token 数
   */
  static AppliedCompaction applyCompactedSummary(
      AgentState state,
      ReasoningInput input,
      SplitMessages split,
      List<List<Msg>> units,
      int splitIndex,
      int schemaTokens,
      String summaryText) {
    Msg handoff =
        Msg.builder().role(MsgRole.USER).textContent(HANDOFF_PREFIX + summaryText).build();
    List<Msg> tailMessages =
        pruneExcessInlineImages(
            flatten(units.subList(splitIndex, units.size())),
            ContextCompactionMiddleware.MAX_INLINE_IMAGES);
    List<Msg> compactedContext = new ArrayList<>();
    compactedContext.addAll(split.internalSystems());
    compactedContext.add(handoff);
    compactedContext.addAll(tailMessages);
    writeContextInPlace(state, compactedContext);
    List<Msg> rebuiltMessages = rebuildMessages(split.leadingSystem(), compactedContext);
    int afterTokens = estimateTokens(rebuiltMessages, schemaTokens);
    ReasoningInput rebuiltInput =
        new ReasoningInput(rebuiltMessages, input.tools(), input.options());
    return new AppliedCompaction(rebuiltInput, afterTokens);
  }

  /**
   * 统计消息列表中直接附带或嵌套在工具回执中的内联图片总数。
   *
   * @param messages 待统计消息序列
   * @return 内联图片数量
   */
  static int countInlineImages(List<Msg> messages) {
    if (CollectionUtils.isEmpty(messages)) {
      return 0;
    }
    int count = 0;
    for (Msg message : messages) {
      for (ContentBlock block : message.getContent()) {
        if (block instanceof ImageBlock) {
          count++;
        } else if (block instanceof ToolResultBlock result
            && !CollectionUtils.isEmpty(result.getOutput())) {
          for (ContentBlock outputBlock : result.getOutput()) {
            if (outputBlock instanceof ImageBlock) {
              count++;
            }
          }
        }
      }
    }
    return count;
  }

  /**
   * 在 L2 压缩边界保留最近的 {@code maxKeep} 张内联图片，将更早超出的图片替换为简短文字说明。
   *
   * @param messages 待处理消息序列
   * @param maxKeep 最多保留的内联图片数
   * @return 处理后的消息列表
   */
  static List<Msg> pruneExcessInlineImages(List<Msg> messages, int maxKeep) {
    int total = countInlineImages(messages);
    if (total <= maxKeep) {
      return messages;
    }
    int[] remainingToReplace = {total - maxKeep};
    List<Msg> result = new ArrayList<>(messages.size());
    for (Msg message : messages) {
      if (remainingToReplace[0] <= 0) {
        result.add(message);
        continue;
      }
      result.add(replaceOldImagesInMessage(message, remainingToReplace));
    }
    return List.copyOf(result);
  }

  static int estimateTokens(List<Msg> messages, int schemaTokens) {
    return TokenCounterUtil.calculateToken(messages) + schemaTokens;
  }

  static int estimateSchemaTokens(List<ToolSchema> tools) {
    if (CollectionUtils.isEmpty(tools)) {
      return 0;
    }
    return (int) Math.ceil(JsonUtils.toJson(tools).length() / 2.5);
  }

  static List<Msg> flatten(List<List<Msg>> units) {
    List<Msg> flattened = new ArrayList<>();
    for (List<Msg> unit : units) {
      flattened.addAll(unit);
    }
    return flattened;
  }

  private static void writeContextInPlace(AgentState state, List<Msg> compactedContext) {
    if (state != null) {
      List<Msg> mutable = state.contextMutable();
      mutable.clear();
      mutable.addAll(compactedContext);
    }
  }

  private static List<Msg> rebuildMessages(Msg leadingSystem, List<Msg> compactedContext) {
    List<Msg> rebuilt = new ArrayList<>(compactedContext.size() + 1);
    if (leadingSystem != null) {
      rebuilt.add(leadingSystem);
    }
    rebuilt.addAll(compactedContext);
    return rebuilt;
  }

  private static Msg replaceOldImagesInMessage(Msg message, int[] remainingToReplace) {
    List<ContentBlock> updated = new ArrayList<>(message.getContent().size());
    boolean changed = false;
    for (ContentBlock block : message.getContent()) {
      if (remainingToReplace[0] > 0 && block instanceof ImageBlock) {
        TextBlock placeholder =
            TextBlock.builder()
                .text(ContextCompactionMiddleware.COMPACTED_IMAGE_PLACEHOLDER)
                .build();
        updated.add(placeholder);
        remainingToReplace[0]--;
        changed = true;
      } else if (remainingToReplace[0] > 0 && block instanceof ToolResultBlock toolResult) {
        ToolResultBlock replaced = replaceOldImagesInToolResult(toolResult, remainingToReplace);
        updated.add(replaced);
        changed |= replaced != toolResult;
      } else {
        updated.add(block);
      }
    }
    return changed ? message.withContent(updated) : message;
  }

  private static ToolResultBlock replaceOldImagesInToolResult(
      ToolResultBlock result, int[] remainingToReplace) {
    if (CollectionUtils.isEmpty(result.getOutput())) {
      return result;
    }
    List<ContentBlock> output = new ArrayList<>(result.getOutput().size());
    boolean changed = false;
    for (ContentBlock item : result.getOutput()) {
      if (remainingToReplace[0] > 0 && item instanceof ImageBlock) {
        TextBlock placeholder =
            TextBlock.builder()
                .text(ContextCompactionMiddleware.COMPACTED_IMAGE_PLACEHOLDER)
                .build();
        output.add(placeholder);
        remainingToReplace[0]--;
        changed = true;
      } else {
        output.add(item);
      }
    }
    if (!changed) {
      return result;
    }
    return ToolResultBlock.builder()
        .id(result.getId())
        .name(result.getName())
        .state(result.getState())
        .metadata(result.getMetadata())
        .output(output)
        .build();
  }

  private static boolean hasToolUse(Msg message) {
    return !message.getContentBlocks(ToolUseBlock.class).isEmpty();
  }

  private static boolean isToolResultMessage(Msg message) {
    return message.getRole() == MsgRole.TOOL
        || !message.getContentBlocks(ToolResultBlock.class).isEmpty();
  }

  /**
   * 从 ReasoningInput 拆分出的系统提示词、内部系统消息与可压缩对话轮次消息。
   *
   * @param leadingSystem 框架置于首位的系统提示词，不存在时为 null
   * @param internalSystems 上下文中需常驻保留的其他系统消息列表
   * @param turns 可按原子轮次切分的非系统历史消息列表
   */
  record SplitMessages(Msg leadingSystem, List<Msg> internalSystems, List<Msg> turns) {}

  /**
   * 应用 L2 摘要压缩后的重建结果。
   *
   * @param rebuiltInput 写回并重建后的推理输入
   * @param afterTokens 压缩后估算总 Token 数（含工具 Schema）
   */
  record AppliedCompaction(ReasoningInput rebuiltInput, int afterTokens) {}
}
