import yaml
import sys
import collections

def add_jaeger(file_path):
    with open(file_path, 'r') as f:
        content = f.read()

    # Add jaeger service if not exists
    if 'jaeger:' not in content:
        jaeger_block = """
  jaeger:
    image: jaegertracing/all-in-one:latest
    container_name: jaeger
    ports:
      - "16686:16686"
      - "4317:4317"
    environment:
      - COLLECTOR_OTLP_ENABLED=true
    networks:
      - toca-network
"""
        # Insert before toca-auth or after rabbitmq
        if 'toca-auth:' in content:
            content = content.replace('  toca-auth:', jaeger_block + '\n  toca-auth:')
        else:
            content += jaeger_block

    # Add OTEL_EXPORTER_OTLP_ENDPOINT to all toca-* services and gateway
    lines = content.split('\n')
    out = []
    in_environment = False
    service_name = None
    for i, line in enumerate(lines):
        stripped = line.strip()
        
        # Check if line defines a new service
        if line.startswith('  ') and not line.startswith('    ') and stripped.endswith(':'):
            service_name = stripped[:-1]
            in_environment = False

        if stripped == 'environment:':
            in_environment = True
            
        out.append(line)

        # After 'environment:' add the env var if it's a toca-* service or gateway
        if in_environment and stripped == 'environment:':
            if service_name and (service_name.startswith('toca-') or service_name == 'gateway'):
                # Check if it already has OTEL_EXPORTER_OTLP_ENDPOINT
                # Look ahead
                has_otel = False
                for j in range(i+1, min(i+20, len(lines))):
                    if lines[j].strip() == '' or (lines[j].startswith('  ') and not lines[j].startswith('    ')):
                        break
                    if 'OTEL_EXPORTER_OTLP_ENDPOINT' in lines[j]:
                        has_otel = True
                        break
                
                if not has_otel:
                    # Detect indentation
                    indent = len(line) - len(line.lstrip()) + 2
                    out.append(' ' * indent + '- OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4317')

    with open(file_path, 'w') as f:
        f.write('\n'.join(out))

add_jaeger('docker-compose.yml')
add_jaeger('docker-compose.prod.yml')
