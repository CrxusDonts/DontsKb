FROM postgres:17.6-alpine

ARG PGVECTOR_VERSION=v0.8.2

RUN apk add --no-cache --virtual .pgvector-build git build-base \
    && git clone --branch "${PGVECTOR_VERSION}" --depth 1 https://github.com/pgvector/pgvector.git /tmp/pgvector \
    && make -C /tmp/pgvector OPTFLAGS="" WITH_LLVM=0 \
    && make -C /tmp/pgvector install WITH_LLVM=0 \
    && rm -rf /tmp/pgvector \
    && apk del .pgvector-build
