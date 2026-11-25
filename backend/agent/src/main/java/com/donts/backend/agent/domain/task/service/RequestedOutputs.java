package com.donts.backend.agent.domain.task.service;

import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import com.donts.backend.agent.domain.task.model.RequestedOutput;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.experimental.UtilityClass;

/** 从用户明确要求的文件名、格式和文件数量建立交付项。 */
@UtilityClass
public class RequestedOutputs {
  /** 单次模型理解可以补充的文件项上限。 */
  private static final int MAX_MODEL_TARGETS = 32;

  /** 工作区发布允许的相对路径长度。 */
  private static final int MAX_PATH_LENGTH = 256;

  /** 工作区发布允许的相对路径层数。 */
  private static final int MAX_PATH_SEGMENTS = 8;

  /** 模型给出的扩展名接受可省略的前导点。 */
  private static final Pattern EXTENSION_VALUE = Pattern.compile("(?i)\\.?[a-z0-9]{1,16}");

  /** 拆分句子时保留文件扩展名。 */
  private static final Pattern SENTENCES = Pattern.compile("[。！？；!?;\\r\\n]+|\\.\\s+");

  /** 只在句首或逗号后识别显式执行指令。 */
  private static final Pattern COMMAND =
      Pattern.compile(
          "(?i)(?:^|(?<=[，,：:]))\\s*(?:(?:请|帮我|分别|再)\\s*)*"
              + "(?:生成|创建|制作|导出(?:为|成)?|输出(?:为|成)?|保存为|另存为|给我"
              + "|(?:(?:please|can you)\\s+)?(?:create|generate|write|make|(?<export>export|save|convert))\\b)\\s*");

  /** 英文转换指令只取目标部分。 */
  private static final Pattern EXPORT_TARGET =
      Pattern.compile("(?i)^(?:[^,，]{1,120}?\\s+)?(?:as|into|to)\\s+");

  /** 文件列表允许引号内包含空格或分隔符。 */
  private static final Pattern QUOTED = Pattern.compile("`[^`]+`|\"[^\"]+\"|“[^”]+”");

  /** 从文件名列表中分离相邻目标。 */
  private static final Pattern PARTS =
      Pattern.compile(
          QUOTED.pattern()
              + "|[,，、]|(?i:\\s+and\\s+)"
              + "|(?:(?<=[\\sA-Za-z0-9`\"”])|(?<=文件))(?:以及|和|及|与)\\s*");

  /** 无引号的完整文件名或相对路径。 */
  private static final Pattern FILE_NAME =
      Pattern.compile(
          "(?:\\./)?(?:[\\p{L}\\p{N}_.-]+/)*"
              + "[\\p{L}\\p{N}_][\\p{L}\\p{N}_.-]*\\.[A-Za-z0-9]{1,16}(?![A-Za-z0-9_/-])");

  /** 文件对象之前可指定数量和可下载要求。 */
  private static final Pattern FILE_PREFIX =
      Pattern.compile(
          "(?i)^(?:(?<count>[1-9][0-9]?|一|两|二|三|two|three|a|an)\\s*(?:个|份|\\s)\\s*)?"
              + "(?<download>可下载的?\\s*|downloadable\\s+)?");

  /** 仅在“文件”前识别未命名的扩展名。 */
  private static final Pattern FILE_OBJECT =
      Pattern.compile(
          "(?i)^(?:`?\\.?(?<extension>[a-z][a-z0-9]{0,15})`?\\s*)?"
              + "(?:files?\\b|文件(?!名|夹|路径|解析|说明|内容))"
              + "(?=$|[.。!?)）\\s]|给我|供下载)");

  /** 带引号的完整文件名仍须包含明确扩展名。 */
  private static final Pattern HAS_EXTENSION = Pattern.compile("[^/.]\\.[A-Za-z0-9]{1,16}$");

  /**
   * 判断消息是否明确请求交付文件，供会话路由与任务交付共用。
   *
   * @param instruction 当前用户要求
   * @return 是否存在文件交付项
   */
  public static boolean isRequested(String instruction) {
    return !parse(instruction).isEmpty();
  }

  /**
   * 补齐当前目标修订的文件交付项，保留先前声明的要求及标识。
   *
   * @param taskId 当前任务
   * @param goalRevision 当前目标修订
   * @param goal 完整目标
   * @param existing 已声明的要求
   * @return 当前要求
   */
  public static List<DeliveryRequirement> declare(
      String taskId, long goalRevision, String goal, List<DeliveryRequirement> existing) {
    return declare(taskId, goalRevision, goal, existing, List.of());
  }

  /**
   * 合并模型理解的文件清单与能从目标直接识别的文件要求。
   * @param taskId 当前任务
   * @param goalRevision 当前目标修订
   * @param goal 完整目标
   * @param existing 已声明的要求
   * @param modelOutputs 会话模型声明的文件项
   * @return 当前要求
   */
  public static List<DeliveryRequirement> declare(
      String taskId,
      long goalRevision,
      String goal,
      List<DeliveryRequirement> existing,
      List<RequestedOutput> modelOutputs) {
    List<FileTarget> targets = mergeTargets(parse(goal), modelTargets(modelOutputs));
    if (targets.isEmpty()) {
      return existing;
    }
    List<DeliveryRequirement> requirements = new ArrayList<>(existing);
    List<OutputRequirement> unassigned = new ArrayList<>();
    for (DeliveryRequirement requirement : existing) {
      if (requirement instanceof OutputRequirement output && output.required()) {
        unassigned.add(output);
      }
    }
    Map<FileTarget, Integer> occurrences = new HashMap<>();
    for (FileTarget target : targets) {
      int ordinal = occurrences.merge(target, 1, Integer::sum);
      if (!claimExisting(target, unassigned)) {
        OutputRequirement requirement =
            OutputRequirement.builder()
                .deliveryId(deliveryId(taskId, goalRevision, target, ordinal))
                .goalRevision(goalRevision)
                .label(target.label())
                .expectedPath(target.path())
                .expectedExtension(target.extension())
                .required(true)
                .build();
        requirements.add(requirement);
      }
    }
    return List.copyOf(requirements);
  }

  /**
   * 将追加引导前已声明的文件要求带入下一目标修订。
   * @param taskId 当前任务
   * @param goalRevision 原目标修订
   * @param existing 原修订已持久化的要求
   * @return 需要继续满足的文件条件
   */
  public static List<RequestedOutput> carryForward(
      String taskId, long goalRevision, List<DeliveryRequirement> existing) {
    List<RequestedOutput> carried = new ArrayList<>();
    Map<FileTarget, Integer> occurrences = new HashMap<>();
    for (DeliveryRequirement requirement : existing) {
      if (requirement instanceof OutputRequirement output && output.required()) {
        FileTarget target = new FileTarget(output.expectedPath(), output.expectedExtension());
        int ordinal = occurrences.getOrDefault(target, 0) + 1;
        if (deliveryId(taskId, goalRevision, target, ordinal).equals(output.deliveryId())) {
          occurrences.put(target, ordinal);
          carried.add(new RequestedOutput(target.path(), target.extension()));
        }
      }
    }
    return List.copyOf(carried);
  }

  private static String deliveryId(
      String taskId, long goalRevision, FileTarget target, int ordinal) {
    String key = taskId + ":g" + goalRevision + ":requested-output:" + target.key() + ":" + ordinal;
    return UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8)).toString();
  }

  private static List<FileTarget> modelTargets(List<RequestedOutput> outputs) {
    List<FileTarget> targets = new ArrayList<>();
    if (outputs == null) {
      return targets;
    }
    for (RequestedOutput output : outputs) {
      if (targets.size() == MAX_MODEL_TARGETS) {
        break;
      }
      if (output == null) {
        continue;
      }
      String path = output.expectedPath();
      if (path != null && !path.isBlank()) {
        String normalized = relativePath(path.strip());
        if (normalized != null) {
          addNamed(targets, normalized);
        }
        continue;
      }
      String extension = output.expectedExtension();
      if (extension == null || extension.isBlank()) {
        targets.add(new FileTarget(null, null));
      } else if (EXTENSION_VALUE.matcher(extension.strip()).matches()) {
        String normalized = extension.strip().toLowerCase(Locale.ROOT).replaceFirst("^\\.", "");
        targets.add(new FileTarget(null, normalized));
      }
    }
    return targets;
  }

  private static List<FileTarget> mergeTargets(
      List<FileTarget> explicit, List<FileTarget> recognized) {
    List<FileTarget> merged = new ArrayList<>();
    List<FileTarget> unassigned = new ArrayList<>(recognized);
    unassigned.sort(Comparator.comparingInt(FileTarget::specificity).reversed());
    for (FileTarget target :
        explicit.stream()
            .sorted(Comparator.comparingInt(FileTarget::specificity).reversed())
            .toList()) {
      FileTarget resolved = target;
      for (int i = 0; i < unassigned.size(); i++) {
        FileTarget candidate = unassigned.get(i);
        if (target.covers(candidate) || candidate.covers(target)) {
          unassigned.remove(i);
          if (target.path() == null && candidate.specificity() > target.specificity()) {
            resolved = candidate;
          }
          break;
        }
      }
      merged.add(resolved);
    }
    merged.addAll(unassigned);
    merged.sort(Comparator.comparingInt(FileTarget::specificity).reversed());
    return merged;
  }

  private static boolean claimExisting(FileTarget target, List<OutputRequirement> unassigned) {
    for (int i = 0; i < unassigned.size(); i++) {
      OutputRequirement output = unassigned.get(i);
      if (target.covers(new FileTarget(output.expectedPath(), output.expectedExtension()))) {
        unassigned.remove(i);
        return true;
      }
    }
    return false;
  }

  private static List<FileTarget> parse(String instruction) {
    if (instruction == null || instruction.isBlank()) {
      return List.of();
    }
    List<FileTarget> targets = new ArrayList<>();
    for (String sentence : SENTENCES.split(instruction)) {
      Matcher commands = COMMAND.matcher(sentence);
      int start = -1;
      boolean convert = false;
      while (commands.find()) {
        if (start >= 0) {
          addTargets(sentence.substring(start, commands.start()), convert, targets);
        }
        start = commands.end();
        convert = commands.group("export") != null;
      }
      if (start >= 0) {
        addTargets(sentence.substring(start), convert, targets);
      }
    }
    return targets;
  }

  private static void addTargets(String phrase, boolean convert, List<FileTarget> targets) {
    if (convert) {
      phrase = EXPORT_TARGET.matcher(phrase).replaceFirst("");
    }
    Matcher parts = PARTS.matcher(phrase);
    int start = 0;
    while (parts.find()) {
      if (!QUOTED.matcher(parts.group()).matches()) {
        addTarget(phrase.substring(start, parts.start()).strip(), targets);
        start = parts.end();
      }
    }
    addTarget(phrase.substring(start).strip(), targets);
  }

  private static void addTarget(String phrase, List<FileTarget> targets) {
    Matcher prefix = FILE_PREFIX.matcher(phrase);
    prefix.lookingAt();
    String object = phrase.substring(prefix.end());
    String path = fileName(object);
    if (path != null) {
      addNamed(targets, path);
      return;
    }
    Matcher file = FILE_OBJECT.matcher(object);
    boolean explicitFile = file.lookingAt();
    if (explicitFile || prefix.group("download") != null) {
      String extension = explicitFile ? file.group("extension") : null;
      FileTarget target =
          new FileTarget(null, extension == null ? null : extension.toLowerCase(Locale.ROOT));
      int count = fileCount(prefix.group("count"));
      for (int i = 0; i < count; i++) {
        targets.add(target);
      }
    }
  }

  private static int fileCount(String value) {
    return switch (value == null ? "a" : value.toLowerCase(Locale.ROOT)) {
      case "一", "a", "an" -> 1;
      case "两", "二", "two" -> 2;
      case "三", "three" -> 3;
      default -> Integer.parseInt(value);
    };
  }

  private static String fileName(String object) {
    Matcher quoted = QUOTED.matcher(object);
    Matcher plain = FILE_NAME.matcher(object);
    String path;
    if (quoted.lookingAt()) {
      path = object.substring(1, quoted.end() - 1);
    } else if (plain.lookingAt()) {
      path = plain.group();
    } else {
      return null;
    }
    if (path.startsWith("./")) {
      path = path.substring(2);
    }
    return HAS_EXTENSION.matcher(path).find() ? relativePath(path) : null;
  }

  private static String relativePath(String path) {
    String normalized = Normalizer.normalize(path, Normalizer.Form.NFC);
    if (normalized.isBlank()
        || normalized.length() > MAX_PATH_LENGTH
        || normalized.contains("\\")
        || normalized.contains(":")
        || normalized
            .codePoints()
            .anyMatch(c -> Character.isISOControl(c) || (c >= 0xD800 && c <= 0xDFFF))) {
      return null;
    }
    String[] segments = normalized.split("/", -1);
    if (segments.length > MAX_PATH_SEGMENTS) {
      return null;
    }
    for (String segment : segments) {
      if (segment.isEmpty() || segment.equals(".") || segment.equals("..")) {
        return null;
      }
    }
    return normalized;
  }

  private static void addNamed(List<FileTarget> targets, String path) {
    FileTarget named = new FileTarget(path, null);
    if (!targets.contains(named)) {
      targets.add(named);
    }
  }

  /**
   * 用户指定的单个文件条件。
   * @param path 显式文件路径或文件名
   * @param extension 未指定路径时的扩展名
   */
  private record FileTarget(String path, String extension) {
    private int specificity() {
      if (path != null) {
        return path.contains("/") ? 3 : 2;
      }
      return extension == null ? 0 : 1;
    }

    private String key() {
      if (path != null) {
        return "path:" + path;
      }
      return extension == null ? "any" : "extension:" + extension;
    }

    private String label() {
      if (path != null) {
        return path;
      }
      return extension == null ? "可下载文件" : "可下载的 " + extension.toUpperCase(Locale.ROOT) + " 文件";
    }

    private boolean covers(FileTarget other) {
      if (path != null) {
        return path.equals(other.path)
            || (!path.contains("/") && other.path != null && other.path.endsWith("/" + path));
      }
      if (extension == null) {
        return true;
      }
      if (other.path != null) {
        return other.path.toLowerCase(Locale.ROOT).endsWith("." + extension);
      }
      return Objects.equals(extension, other.extension);
    }
  }
}
