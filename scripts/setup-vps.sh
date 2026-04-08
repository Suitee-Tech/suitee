#!/bin/bash
set -e

echo "=================================================="
echo "Hostinger VPS Docker Setup Script"
echo "=================================================="

# Wait for network and DNS to be ready (Alpine sometimes needs a few seconds after boot)
sleep 5

# Update package repository
echo "-> Updating package lists..."
apk update

# Install dependencies and Docker
echo "-> Installing Docker and Docker Compose..."
apk add curl vim htop git docker docker-cli-compose

# Enable Docker on boot
echo "-> Enabling Docker service..."
rc-update add docker boot

# Start Docker immediately
echo "-> Starting Docker..."
service docker start

# Wait for Docker socket
echo "-> Waiting for Docker daemon to be ready..."
while ! docker info >/dev/null 2>&1; do
    sleep 2
done

# Create a project directory
echo "-> Setting up project directory..."
mkdir -p /root/toca

echo "=================================================="
echo "✅ Setup Complete!"
echo "Docker version: $(docker --version)"
echo "Docker Compose version: $(docker compose version)"
echo "=================================================="
