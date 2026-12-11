# Imagem local/dev do Documenso com patches pt-BR e wrapper de startup embutidos.
# Base pinada por digest para builds reprodutíveis (P1-16).
FROM documenso/documenso@sha256:f9976d2142d34ee89506e161b0a5ec859a0c327f3fe0a398b46d3941fc8dd35e

COPY --chown=1001:65533 --chmod=0755 patch-ptbr.sh /docker-patches/patch-ptbr.sh
COPY --chown=1001:65533 --chmod=0755 start-wrapper.sh /docker-patches/start-wrapper.sh
COPY --chown=1001:65533 --chmod=0644 apply-ptbr-patch.mjs /docker-patches/apply-ptbr-patch.mjs
COPY --chown=1001:65533 --chmod=0644 bootstrap-local.mjs /docker-patches/bootstrap-local.mjs

# Embute overrides pt-BR no build da imagem (funciona mesmo sem bind-mount em qualquer ambiente)
RUN DOCUMENSO_SKIP_DB_PATCH=1 sh /docker-patches/patch-ptbr.sh --files-only

CMD ["sh", "/docker-patches/start-wrapper.sh"]
