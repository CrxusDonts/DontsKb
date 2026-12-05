package com.donts.backend.agent.infrastructure.engine.context;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.util.Random;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class ImageDownscalerTest {
  @Test
  void downscales2304x1296OpaquePngToMax1280JpegUnder150KB() throws Exception {
    // 构造 2304×1296 真实感图表/渐变 PNG（原始体积 > 300 KB，缩放至 1280×720 JPEG 后应 <= 150 KB）。
    BufferedImage img = new BufferedImage(2304, 1296, BufferedImage.TYPE_INT_RGB);
    for (int y = 0; y < img.getHeight(); y++) {
      for (int x = 0; x < img.getWidth(); x++) {
        int r = (int) (40 + 180.0 * x / img.getWidth());
        int gr = (int) (60 + 160.0 * y / img.getHeight());
        int b = (int) (100 + 120.0 * ((x + y) % 512) / 512.0);
        img.setRGB(x, y, (r << 16) | (gr << 8) | b);
      }
    }
    Graphics2D g = img.createGraphics();
    try {
      for (int i = 0; i < 40; i++) {
        g.setColor(new Color((i * 37) % 256, (i * 73) % 256, (i * 113) % 256));
        g.fillRoundRect(80 + (i % 8) * 260, 80 + (i / 8) * 230, 200, 140, 24, 24);
      }
    } finally {
      g.dispose();
    }
    ByteArrayOutputStream rawOut = new ByteArrayOutputStream();
    assertThat(ImageIO.write(img, "png", rawOut)).isTrue();
    byte[] rawPng = rawOut.toByteArray();
    assertThat(rawPng.length).isGreaterThan(300 * 1024);

    ImageDownscaler.ScaledImage scaled = ImageDownscaler.downscale(rawPng, "image/png");

    assertThat(scaled.width()).isEqualTo(1280);
    assertThat(scaled.height()).isEqualTo(720);
    assertThat(scaled.mediaType()).isEqualTo("image/jpeg");
    assertThat(scaled.bytes().length).isLessThanOrEqualTo(ImageDownscaler.TARGET_MAX_BYTES);
    BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(scaled.bytes()));
    assertThat(decoded).isNotNull();
    assertThat(decoded.getWidth()).isEqualTo(1280);
    assertThat(decoded.getHeight()).isEqualTo(720);
  }

  @Test
  void stepsDownEdgeFurtherWhenHighEntropyNoiseExceeds150KBAt1280() throws Exception {
    BufferedImage img = new BufferedImage(2304, 1296, BufferedImage.TYPE_INT_RGB);
    Random random = new Random(42L);
    for (int y = 0; y < img.getHeight(); y += 4) {
      for (int x = 0; x < img.getWidth(); x += 4) {
        int rgb = new Color(random.nextInt(256), random.nextInt(256), random.nextInt(256)).getRGB();
        for (int dy = 0; dy < 4 && y + dy < img.getHeight(); dy++) {
          for (int dx = 0; dx < 4 && x + dx < img.getWidth(); dx++) {
            img.setRGB(x + dx, y + dy, rgb);
          }
        }
      }
    }
    ByteArrayOutputStream rawOut = new ByteArrayOutputStream();
    assertThat(ImageIO.write(img, "png", rawOut)).isTrue();

    ImageDownscaler.ScaledImage scaled =
        ImageDownscaler.downscale(rawOut.toByteArray(), "image/png");

    assertThat(scaled.mediaType()).isEqualTo("image/jpeg");
    assertThat(Math.max(scaled.width(), scaled.height()))
        .isLessThanOrEqualTo(ImageDownscaler.MAX_EDGE);
    assertThat(scaled.bytes().length).isLessThanOrEqualTo(ImageDownscaler.TARGET_MAX_BYTES);
  }

  @Test
  void preservesAlphaAsPngWithin1280Edge() throws Exception {
    BufferedImage img = new BufferedImage(2000, 1000, BufferedImage.TYPE_INT_ARGB);
    Graphics2D g = img.createGraphics();
    try {
      g.setColor(new Color(0, 120, 255, 128));
      g.fillRect(100, 100, 1800, 800);
    } finally {
      g.dispose();
    }
    ByteArrayOutputStream rawOut = new ByteArrayOutputStream();
    assertThat(ImageIO.write(img, "png", rawOut)).isTrue();

    ImageDownscaler.ScaledImage scaled =
        ImageDownscaler.downscale(rawOut.toByteArray(), "image/png");

    assertThat(scaled.width()).isEqualTo(1280);
    assertThat(scaled.height()).isEqualTo(640);
    assertThat(scaled.mediaType()).isEqualTo("image/png");
    assertThat(scaled.bytes().length).isLessThanOrEqualTo(ImageDownscaler.TARGET_MAX_BYTES);
  }

  @Test
  void keepsSmallImageWithinBudgetWithoutUpscaling() throws Exception {
    BufferedImage img = new BufferedImage(400, 300, BufferedImage.TYPE_INT_RGB);
    Graphics2D g = img.createGraphics();
    try {
      g.setColor(Color.WHITE);
      g.fillRect(0, 0, 400, 300);
      g.setColor(Color.BLUE);
      g.fillOval(50, 50, 200, 200);
    } finally {
      g.dispose();
    }
    ByteArrayOutputStream rawOut = new ByteArrayOutputStream();
    assertThat(ImageIO.write(img, "png", rawOut)).isTrue();
    byte[] raw = rawOut.toByteArray();

    ImageDownscaler.ScaledImage scaled = ImageDownscaler.downscale(raw, "image/png");

    assertThat(scaled.width()).isEqualTo(400);
    assertThat(scaled.height()).isEqualTo(300);
    assertThat(scaled.bytes().length).isLessThanOrEqualTo(ImageDownscaler.TARGET_MAX_BYTES);
  }
}
