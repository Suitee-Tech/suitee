import os
import re

for root, dirs, files in os.walk('.'):
    if 'main.go' in files and 'cmd/server' in root:
        filepath = os.path.join(root, 'main.go')
        with open(filepath, 'r') as f:
            content = f.read()
        
        # Replace NewRabbitMQEventBus(cfg.RabbitMQ.URI) with NewRabbitMQEventBus(cfg.RabbitMQ.URI, db.DB)
        new_content = re.sub(r'events\.NewRabbitMQEventBus\((.*?)\)', r'events.NewRabbitMQEventBus(\1, db.DB)', content)
        
        if new_content != content:
            with open(filepath, 'w') as f:
                f.write(new_content)
            print(f"Updated {filepath}")
