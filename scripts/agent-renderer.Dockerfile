# Fixed one-shot renderer, installed at build time; requests never pull/install.
FROM eclipse-temurin:25-jre@sha256:ecdc0adb37bde1a281c4d245a3cd535004b1fc8322d560f5b09463b248c81df0
USER root
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY renderer-install/ /renderer-install/
RUN java -cp '/renderer-install/*' com.microsoft.playwright.CLI install --with-deps --only-shell chromium \
    && apt-get install -y --no-install-recommends fonts-noto-cjk unzip \
    && rm -rf /var/lib/apt/lists/* /renderer-install \
    && useradd --create-home --uid 1001 pwuser && chmod -R a+rX /ms-playwright
# Execute the fixed SDK Node from the read-only image, never from noexec /tmp.
COPY renderer-install/driver-bundle-1.62.0.jar /opt/frozen-driver.jar
COPY renderer-install/driver-1.62.0.jar /opt/frozen-driver-code.jar
RUN set -eu; case "$(uname -m)" in aarch64) arch=linux-arm64;; x86_64) arch=linux;; *) exit 1;; esac; \
    unzip -q /opt/frozen-driver.jar "driver/$arch/*" -d /opt/playwright-sdk \
    && ln -s "/opt/playwright-sdk/driver/$arch" /opt/playwright-driver \
    && unzip -q /opt/frozen-driver-code.jar 'driver/package/*' -d /opt/playwright-code \
    && ln -s /opt/playwright-code/driver/package /opt/playwright-driver/package \
    && chmod -R a+rX /opt/playwright-sdk /opt/playwright-code \
    && chmod a+rx /opt/playwright-driver/node && rm /opt/frozen-driver.jar /opt/frozen-driver-code.jar
ENV PLAYWRIGHT_DRIVER_DIR=/opt/playwright-driver
WORKDIR /app
COPY app.jar /app/app.jar
RUN unzip -q app.jar 'BOOT-INF/*' && rm app.jar && chmod -R a-w /app
ENV HOME=/tmp/pwuser PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
USER pwuser
ENTRYPOINT ["timeout","--signal=KILL","30s","java","-Xmx256m","-Djava.awt.headless=true","-cp","/app/BOOT-INF/classes:/app/BOOT-INF/lib/*","com.donts.backend.agent.infrastructure.content.render.RenderWorker"]
