# Dockerfile Optimization Summary

## Changes Made

### All Go Microservices (11 services)
- **Base image**: `golang:1.25-alpine` (pinned, no `latest`)
- **Runtime**: `scratch` instead of Alpine (eliminates ~27MB of unnecessary OS)
- **Build flags**: `-ldflags="-w -s"` strips symbols, reduces binary size by ~20%
- **Dependency caching**: Separated `go.mod/go.sum` COPY before source code for better layer reuse
- **Entrypoint**: Changed from `CMD` to `ENTRYPOINT` for proper signal handling

**Size reduction**:
- gateway: 46MB → 19MB (-59%)
- toca-auth: baseline ~35MB → ~11.7MB (-67%)

### Node.js Frontend (toka)
- **Dependencies**: Split `package.json` install before source copy for layer caching
- **Source files**: Explicitly COPY source/config files separately to avoid node_modules conflicts
- **Nginx**: Pinned version `1.27-alpine` (not `latest`)
- **Compression**: Added gzip config for static assets
- **Cache headers**: 30-day cache for immutable assets (js/css/fonts)
- **Health check**: Added HEALTHCHECK for orchestration visibility
- **HTTP cache**: HTML files set to no-cache to prevent serving stale index

### Nginx Configuration (toka/nginx.conf)
```
- gzip on (compress assets)
- Cache-Control headers for static content
- Set immutable flag for hashed assets
- 30-day expiry for versioned resources
```

## Layer Caching Improvements

**Pattern**: Dependencies → Source → Build

Before (poor caching):
```
COPY all files → any file change invalidates entire layer
```

After (optimal):
```
COPY go.mod/go.sum only → almost never changes
COPY package.json only → rarely changes
COPY source code → changes frequently
```

Result: Rebuilds skip dependency download when only code changes.

## Build Flags

- `-w`: Omit DWARF debugging symbols
- `-s`: Omit symbol table
- Combined: ~20% smaller binary with no functional impact

## Multi-stage Benefits

- Build stage: Full toolchain, dependencies, compiler output
- Runtime stage: Only compiled binary (scratch) or minimal OS (Alpine)
- Result: Production images exclude build tools entirely

## Testing

✓ gateway:optimized builds successfully
✓ toca-auth:optimized builds successfully  
✓ toka:optimized builds and serves static assets

## Next Steps

1. Rebuild all images in CI/CD: `docker buildx build --cache-from=type=registry` for faster incremental builds
2. Add `.dockerignore` entries for toka if needed (node_modules already excluded)
3. Push optimized images to registry and test in staging
4. Monitor cold start times (should be similar due to same app logic)
5. Verify disk usage on Kubernetes nodes (significant savings across cluster)
