package com.donts.backend.capture.application.preview.port;

import com.donts.backend.capture.domain.preview.model.WebMetadata;
import java.net.URI;

public interface WebMetadataParser {
  WebMetadata parse(byte[] bytes, String contentType, URI source);
}
