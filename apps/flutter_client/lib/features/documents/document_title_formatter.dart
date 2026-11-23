import 'package:flutter/services.dart';

class DocumentTitleFormatter extends TextInputFormatter {
  const DocumentTitleFormatter();

  static final _lineBreaks = RegExp(r'[\r\n]+');

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final composing = newValue.composing;
    if ((composing.isValid && !composing.isCollapsed) ||
        !_lineBreaks.hasMatch(newValue.text)) {
      return newValue;
    }
    final text = newValue.text.replaceAll(_lineBreaks, ' ');
    int normalizeOffset(int offset) => offset < 0
        ? offset
        : newValue.text
              .substring(0, offset.clamp(0, newValue.text.length))
              .replaceAll(_lineBreaks, ' ')
              .length;
    return newValue.copyWith(
      text: text,
      selection: newValue.selection.copyWith(
        baseOffset: normalizeOffset(newValue.selection.baseOffset),
        extentOffset: normalizeOffset(newValue.selection.extentOffset),
      ),
      composing: TextRange.empty,
    );
  }
}
