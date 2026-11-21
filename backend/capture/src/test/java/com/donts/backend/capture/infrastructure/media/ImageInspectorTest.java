package com.donts.backend.capture.infrastructure.media;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.capture.domain.snapshot.model.ImageMetadata;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class ImageInspectorTest {
  private final ImageInspector inspector = new ImageInspector();

  @Test
  void inspectsRealPngJpegAndGifDimensions() throws Exception {
    byte[] png = encodeImage(320, 240, "png");
    byte[] jpeg = encodeImage(640, 480, "jpeg");
    byte[] gif = encodeImage(128, 96, "gif");

    assertThat(inspector.inspect(png)).contains(new ImageMetadata("image/png", "png", 320, 240));
    assertThat(inspector.inspect(jpeg)).contains(new ImageMetadata("image/jpeg", "jpg", 640, 480));
    assertThat(inspector.inspect(gif)).contains(new ImageMetadata("image/gif", "gif", 128, 96));
  }

  @Test
  void inspectsWebpLossyLosslessAndExtendedHeaders() {
    byte[] vp8 = buildWebpVp8(800, 600);
    byte[] vp8l = buildWebpVp8L(1024, 768);
    byte[] vp8x = buildWebpVp8X(1920, 1080);

    assertThat(inspector.inspect(vp8)).contains(new ImageMetadata("image/webp", "webp", 800, 600));
    assertThat(inspector.inspect(vp8l))
        .contains(new ImageMetadata("image/webp", "webp", 1024, 768));
    assertThat(inspector.inspect(vp8x))
        .contains(new ImageMetadata("image/webp", "webp", 1920, 1080));
  }

  @Test
  void inspectsAvifIspeBoxInsideMetaHierarchy() {
    byte[] avif = buildAvif(1440, 900);
    Optional<ImageMetadata> result = inspector.inspect(avif);
    assertThat(result).contains(new ImageMetadata("image/avif", "avif", 1440, 900));
  }

  @Test
  void rejectsSpoofedNonImagesTruncatedHeadersAndDimensionBombs() {
    assertThat(inspector.inspect(null)).isEmpty();
    assertThat(inspector.inspect(new byte[0])).isEmpty();
    assertThat(inspector.inspect("<html>not image</html>".getBytes(StandardCharsets.UTF_8)))
        .isEmpty();

    byte[] spoofedPng =
        new byte[] {(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4};
    assertThat(inspector.inspect(spoofedPng)).isEmpty();

    byte[] hugeWebp = buildWebpVp8X(16_385, 100);
    assertThat(inspector.inspect(hugeWebp)).isEmpty();

    byte[] overPixelBudget = buildWebpVp8X(9_000, 9_000);
    assertThat(inspector.inspect(overPixelBudget)).isEmpty();
  }

  private static byte[] encodeImage(int width, int height, String format) throws Exception {
    BufferedImage img = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    assertThat(ImageIO.write(img, format, out)).isTrue();
    return out.toByteArray();
  }

  private static byte[] buildWebpVp8(int width, int height) {
    ByteBuffer buf = ByteBuffer.allocate(30).order(ByteOrder.LITTLE_ENDIAN);
    buf.put("RIFF".getBytes(StandardCharsets.US_ASCII));
    buf.putInt(22);
    buf.put("WEBP".getBytes(StandardCharsets.US_ASCII));
    buf.put("VP8 ".getBytes(StandardCharsets.US_ASCII));
    buf.putInt(10);
    buf.put((byte) 0x10);
    buf.put((byte) 0x00);
    buf.put((byte) 0x00);
    buf.put((byte) 0x9D);
    buf.put((byte) 0x01);
    buf.put((byte) 0x2A);
    buf.putShort((short) width);
    buf.putShort((short) height);
    return buf.array();
  }

  private static byte[] buildWebpVp8L(int width, int height) {
    ByteBuffer buf = ByteBuffer.allocate(25).order(ByteOrder.LITTLE_ENDIAN);
    buf.put("RIFF".getBytes(StandardCharsets.US_ASCII));
    buf.putInt(17);
    buf.put("WEBP".getBytes(StandardCharsets.US_ASCII));
    buf.put("VP8L".getBytes(StandardCharsets.US_ASCII));
    buf.putInt(5);
    buf.put((byte) 0x2F);
    int wMinus1 = width - 1;
    int hMinus1 = height - 1;
    int packed = (wMinus1 & 0x3FFF) | ((hMinus1 & 0x3FFF) << 14);
    buf.putInt(packed);
    return buf.array();
  }

  private static byte[] buildWebpVp8X(int width, int height) {
    ByteBuffer buf = ByteBuffer.allocate(30).order(ByteOrder.LITTLE_ENDIAN);
    buf.put("RIFF".getBytes(StandardCharsets.US_ASCII));
    buf.putInt(22);
    buf.put("WEBP".getBytes(StandardCharsets.US_ASCII));
    buf.put("VP8X".getBytes(StandardCharsets.US_ASCII));
    buf.putInt(10);
    buf.putInt(0);
    int w = width - 1;
    int h = height - 1;
    buf.put((byte) (w & 0xFF));
    buf.put((byte) ((w >> 8) & 0xFF));
    buf.put((byte) ((w >> 16) & 0xFF));
    buf.put((byte) (h & 0xFF));
    buf.put((byte) ((h >> 8) & 0xFF));
    buf.put((byte) ((h >> 16) & 0xFF));
    return buf.array();
  }

  private static byte[] buildAvif(int width, int height) {
    byte[] ftyp = box("ftyp", new byte[] {'a', 'v', 'i', 'f', 0, 0, 0, 0});
    ByteBuffer ispePayload = ByteBuffer.allocate(12).order(ByteOrder.BIG_ENDIAN);
    ispePayload.putInt(0);
    ispePayload.putInt(width);
    ispePayload.putInt(height);
    byte[] ispe = box("ispe", ispePayload.array());
    byte[] ipco = box("ipco", ispe);
    byte[] iprp = box("iprp", ipco);
    byte[] metaPayload = new byte[4 + iprp.length];
    System.arraycopy(iprp, 0, metaPayload, 4, iprp.length);
    byte[] meta = box("meta", metaPayload);
    byte[] avif = new byte[ftyp.length + meta.length];
    System.arraycopy(ftyp, 0, avif, 0, ftyp.length);
    System.arraycopy(meta, 0, avif, ftyp.length, meta.length);
    return avif;
  }

  private static byte[] box(String type, byte[] payload) {
    ByteBuffer buf = ByteBuffer.allocate(8 + payload.length).order(ByteOrder.BIG_ENDIAN);
    buf.putInt(8 + payload.length);
    buf.put(type.getBytes(StandardCharsets.US_ASCII));
    buf.put(payload);
    return buf.array();
  }
}
