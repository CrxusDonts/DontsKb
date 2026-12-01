package com.donts.backend.capture.domain.snapshot.model;

import com.donts.backend.capture.domain.model.CaptureValidation;
import java.util.regex.Pattern;

/**
 * Checks for continuous text or code in the Markdown emitted by the two snapshot extractors.
 * The original snapshot is kept even when it has too little reading material.
 */
final class ReadableSnapshotContent {
  private static final Pattern LIST_ITEM = Pattern.compile("^([-*+]|[0-9]{1,9}[.)])\\s+");
  private static final int MIN_PARAGRAPH_LETTERS = 24;
  private static final int MIN_SENTENCE_LETTERS = 12;
  private static final int MIN_HAN_SENTENCE_LETTERS = 6;
  private static final int MIN_GUIDE_LETTERS = 60;
  private static final int MIN_CODE_CHARACTERS = 12;
  private static final int MIN_PROSE_FOR_LINK_HEAVY_ARTICLE = 600;

  private ReadableSnapshotContent() {}

  static boolean hasBody(String markdown) {
    if (markdown == null) {
      return false;
    }
    String bounded =
        markdown.substring(
            0, Math.min(markdown.length(), CaptureValidation.MAX_READABLE_MARKDOWN_CHARS));
    int proseLines = 0;
    int proseLetters = 0;
    int listLines = 0;
    int listLetters = 0;
    int linksOnly = 0;
    int codeCharacters = 0;
    int fenceLength = 0;
    int fencedCharacters = 0;
    char fenceMarker = 0;
    for (String rawLine : bounded.split("\\R")) {
      String line = rawLine.strip();
      if (line.isEmpty()) {
        continue;
      }
      char first = line.charAt(0);
      int markerCount = countFenceMarkers(line, first);
      if (fenceLength > 0) {
        if (first == fenceMarker
            && markerCount >= fenceLength
            && line.substring(markerCount).isBlank()) {
          codeCharacters += fencedCharacters;
          fenceLength = 0;
        } else {
          fencedCharacters += (int) line.codePoints().filter(Character::isLetterOrDigit).count();
        }
        continue;
      }
      if (markerCount >= 3) {
        fenceLength = markerCount;
        fenceMarker = first;
        fencedCharacters = 0;
        continue;
      }
      if ("#|<".indexOf(first) >= 0) {
        continue;
      }
      var listMarker = LIST_ITEM.matcher(line);
      boolean isListItem = listMarker.find();
      String content = isListItem ? line.substring(listMarker.end()) : line;
      LineEvidence evidence = examine(content);
      if (evidence.links() > 0 && evidence.letters() < MIN_SENTENCE_LETTERS) {
        linksOnly += evidence.links();
        continue;
      }
      if (evidence.letters() >= MIN_PARAGRAPH_LETTERS || endsSentence(content, evidence)) {
        if (isListItem) {
          listLines++;
          listLetters += evidence.letters();
        } else {
          proseLines++;
          proseLetters += evidence.letters();
        }
      }
    }
    if (linksDominate(linksOnly, proseLines + listLines, proseLetters + listLetters)) {
      return false;
    }
    return proseLines > 0
        || (listLines >= 3 && listLetters >= MIN_GUIDE_LETTERS)
        || codeCharacters >= MIN_CODE_CHARACTERS;
  }

  private static boolean linksDominate(int linkCount, int proseLines, int proseLetters) {
    return linkCount >= 4
        && proseLetters < MIN_PROSE_FOR_LINK_HEAVY_ARTICLE
        && proseLines * 4 < linkCount;
  }

  private static int countFenceMarkers(String line, char marker) {
    if (marker != '`' && marker != '~') {
      return 0;
    }
    int count = 1;
    while (count < line.length() && line.charAt(count) == marker) {
      count++;
    }
    return count;
  }

  private static boolean endsSentence(String line, LineEvidence evidence) {
    char end = line.charAt(line.length() - 1);
    if ("。！？".indexOf(end) >= 0) {
      return evidence.letters() >= MIN_HAN_SENTENCE_LETTERS;
    }
    return ".!?".indexOf(end) >= 0
        && !line.endsWith("...")
        && evidence.letters() >= MIN_SENTENCE_LETTERS;
  }

  private static LineEvidence examine(String line) {
    int brackets = 0;
    int destination = 0;
    int links = 0;
    int letters = 0;
    for (int i = 0; i < line.length(); ) {
      int current = line.codePointAt(i);
      i += Character.charCount(current);
      if (current == '\\' && i < line.length()) {
        i += Character.charCount(line.codePointAt(i));
      } else if (destination > 0) {
        if (current == '(') {
          destination++;
        } else if (current == ')') {
          destination--;
        }
      } else if (current == '[') {
        brackets++;
      } else if (current == ']' && brackets > 0) {
        brackets--;
        if (i < line.length() && line.charAt(i) == '(') {
          destination = 1;
          links++;
          i++;
        }
      } else if (brackets == 0 && Character.isLetter(current)) {
        letters++;
      }
    }
    return new LineEvidence(letters, links);
  }

  private record LineEvidence(int letters, int links) {}
}
