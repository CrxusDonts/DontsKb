package com.donts.backend.knowledge.application.exchange.workspace.planning;

import com.donts.backend.common.digest.DigestUtils;
import com.donts.backend.knowledge.domain.exchange.model.ExchangeLimits;
import com.donts.backend.knowledge.domain.exchange.model.ExchangeWarningCode;
import com.donts.backend.knowledge.domain.exchange.model.ImportPlan.Warning;
import com.donts.backend.knowledge.domain.exchange.model.SourceFile;
import com.donts.backend.knowledge.infrastructure.exchange.archive.ZipArchives;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

/**
 * 原始输入的摘要与有界展开；不读取上传文件名所指向的本机路径。
 */
final class ImportSourceCollector {
  private ImportSourceCollector() {}

  static Input collect(List<SourceFile> source) {
    if (source == null
        || source.isEmpty()
        || source.size() > 100
        || source.stream().anyMatch(file -> file == null)) {
      throw ExchangeLimits.invalid();
    }
    // 1. 原始字节摘要绑定预览与确认；不会将随机新ID纳入摘要。
    Map<String, byte[]> entries = new LinkedHashMap<>();
    long size = 0;
    MessageDigest digest = DigestUtils.newSha256();
    for (SourceFile file :
        source.stream().sorted(Comparator.comparing(SourceFile::filename)).toList()) {
      byte[] bytes = file.bytes();
      size += bytes.length;
      if (size > ExchangeLimits.INPUT_BYTES) {
        throw ExchangeLimits.tooLarge();
      }
      byte[] name = file.filename().getBytes(StandardCharsets.UTF_8);
      digest.update(Integer.toString(name.length).getBytes(StandardCharsets.US_ASCII));
      digest.update((byte) 0);
      digest.update(name);
      digest.update(Integer.toString(bytes.length).getBytes(StandardCharsets.US_ASCII));
      digest.update((byte) 0);
      digest.update(bytes);
      if (entries.putIfAbsent(file.filename(), bytes) != null) {
        throw ExchangeLimits.invalid();
      }
    }
    String hash = DigestUtils.hex(digest);
    if (source.size() == 1
        && source.getFirst().filename().toLowerCase(Locale.ROOT).endsWith(".zip")) {
      entries = ZipArchives.read(source.getFirst().bytes());
    } else if (source.stream()
        .anyMatch(file -> file.filename().toLowerCase(Locale.ROOT).endsWith(".zip"))) {
      throw ExchangeLimits.invalid();
    }
    List<Warning> warnings = new ArrayList<>();
    for (String path : new ArrayList<>(entries.keySet())) {
      if (path.equals(".DS_Store") || path.endsWith("/.DS_Store") || path.startsWith("__MACOSX/")) {
        entries.remove(path);
        warnings.add(ExchangeWarningCode.SYSTEM_FILE_SKIPPED.at(path));
      }
    }
    return new Input(hash, entries, warnings);
  }

  /**
   * 当前规划调用独占的展开结果及可累积告警。
   *
   * @param digest   原始输入的确定性摘要
   * @param entries  仅本次上传字节展开得到的相对路径条目
   * @param warnings 输入过滤阶段产生的告警
   */
  record Input(String digest, Map<String, byte[]> entries, List<Warning> warnings) {}
}
