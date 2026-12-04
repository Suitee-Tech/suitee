# Imagem local/dev do Documenso com patches pt-BR e wrapper de startup embutidos.
# Base pinada por digest para builds reprodutíveis (P1-16).
FROM documenso/documenso@sha256:f9976d2142d34ee89506e161b0a5ec859a0c327f3fe0a398b46d3941fc8dd35e

COPY --chmod=0755 patch-ptbr.sh /docker-patches/patch-ptbr.sh
COPY --chmod=0755 start-wrapper.sh /docker-patches/start-wrapper.sh
COPY --chmod=0644 bootstrap-local.mjs /docker-patches/bootstrap-local.mjs
