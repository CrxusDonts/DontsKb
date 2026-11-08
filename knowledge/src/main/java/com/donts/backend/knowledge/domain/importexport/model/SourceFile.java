package com.donts.backend.knowledge.domain.importexport.model;

/**
 * 调用方上传的不可变文件；日志不展开文件内容。
 *
 * @param filename 上传相对文件名
 * @param bytes    原始内容
 */
public record SourceFile(String filename, byte[] bytes) {
  public SourceFile {
    filename = ExchangeLimits.path(filename);
    if (bytes == null) {
      throw ExchangeLimits.invalid();
    }
    bytes = bytes.clone();
  }

  @Override
  public byte[] bytes() {
    return bytes.clone();
  }

  @Override
  public String toString() {
    return "SourceFile[filename=" + filename + ", bytes=REDACTED]";
  }
}
