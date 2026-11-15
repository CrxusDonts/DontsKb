package com.donts.backend.blog.interfaces.http;

/** 公开页面与搜索共用的宽容分页参数解析。 */
final class BlogPageNumber {
  private BlogPageNumber() {}

  static int parse(String value) {
    try {
      double number = Double.parseDouble(value.trim());
      if (!Double.isFinite(number) || number < 1 || number != Math.rint(number)) return 1;
      return (int) Math.min(number, 10000);
    } catch (NumberFormatException ex) {
      return 1;
    }
  }
}
