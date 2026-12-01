package com.donts.backend.capture.domain.snapshot.model;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class CaptureSnapshotTest {
  @Test
  void preservesDirectoryMarkdownWithoutOfferingItAsAReadableArticle() {
    String directory =
        "# Motion gallery\n\n"
            + ("[Shots](https://example.com/shots)\n\n"
                    + "[![Preview\\](https://example.com/preview.png)](https://example.com/demo)\n\n"
                    + "[User interfaces and motion design inspiration](https://example.com/motion)\n\n"
                    + "1,243\n\n")
                .repeat(210);
    CaptureSnapshot snapshot = CaptureSnapshot.builder().readableMarkdown(directory).build();

    assertThat(snapshot.hasReadableContent()).isFalse();
    assertThat(snapshot.readableMarkdown()).isEqualTo(directory);
  }

  @Test
  void distinguishesNavigationShellsFromShortEnglishAndChineseArticles() {
    assertThat(readable("# Gallery\n\nShots\n\nApp Sites\n\nMotion\n\n1,243")).isFalse();
    assertThat(readable("# Projects\n\nLoading...\n\n[Sign in](https://example.com/login)"))
        .isFalse();
    assertThat(readable("# Note\n\nThe cache expires after one hour.")).isTrue();
    assertThat(readable("# 笔记\n\n此缓存一小时后失效。")).isTrue();
    assertThat(readable("# 笔记")).isFalse();
    assertThat(
            readable(
                "# Gallery\n\n[![Preview](https://example.com/image)](https://example.com/gallery)"))
        .isFalse();
  }

  @Test
  void acceptsGuidesWithInlineLinksListsAndCode() {
    assertThat(
            readable(
                """
                # Installation

                The package supports both [Linux](https://example.com/linux) and [macOS](https://example.com/mac).
                After you install the binary, use the commands below to start the service.

                - Open the terminal and make sure the package manager is installed.
                - Download and extract the archive into the application directory.
                - Run the build command from the project root, then start the server.
                """))
        .isTrue();
    assertThat(
            readable(
                """
        1. Open the terminal and set the project folder as your working directory.
        2. Download the package and install its dependencies.
        3. Start the server and check the output for its listening address.
        """))
        .isTrue();
    assertThat(
            readable(
                """
        ```java
        public static void main(String[] args) {
          System.out.println("hello");
        }
        ```
        """))
        .isTrue();
  }

  private static boolean readable(String markdown) {
    return CaptureSnapshot.builder().readableMarkdown(markdown).build().hasReadableContent();
  }
}
