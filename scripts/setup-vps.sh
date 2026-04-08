#!/bin/bash
set -e

echo "Starting Hostinger VPS Setup for Toca Platform..."

# 1. Update system packages
echo "Updating package repositories..."
apk update

# 2. Install Docker and Docker Compose
echo "Installing Docker and Docker Compose..."
apk add docker docker-cli-compose

# 3. Enable Docker to start on boot
echo "Enabling Docker service on boot..."
rc-update add docker boot

# 4. Start the Docker service
echo "Starting Docker service..."
service docker start

# 5. Wait for Docker daemon to be fully ready
echo "Waiting for Docker daemon to start..."
while ! docker info >/dev/null 2>&1; do
    echo "Docker is not running yet... sleeping for 2 seconds."
    sleep 2
done

# 6. Verify installation
echo "Docker installation successful. Versions:"
docker --version
docker compose version

echo ""
echo "=================================================="
echo "✅ Setup Complete!"
echo "Your Hostinger VPS is now ready to receive deployments via GitHub Actions."
echo "=================================================="
