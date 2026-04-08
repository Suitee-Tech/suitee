# Hostinger Deployment Plan

Based on the information retrieved via the Hostinger API MCP, we have identified the following available resources in your Hostinger account:

## 1. Available Hostinger Resources
* **VPS Instance**: `srv1570103.hstgr.cloud` (KVM 4 Plan)
  * **Specs**: 4 CPUs, 16 GB RAM, 200 GB Disk
  * **OS**: Alpine Linux
  * **IP Address**: `76.13.226.235`
  * **Current State**: `stopped`
* **Domain**: `suitee.com.br`

## 2. Current Architecture vs. Target Architecture
Currently, your deployment (`.github/workflows/deploy.yml`) is tightly coupled with AWS (ECS, ECR, DocumentDB, Amazon MQ, ElastiCache, and S3+CloudFront). 

For the Hostinger deployment, we will consolidate this microservices architecture onto the single **KVM 4 VPS** using **Docker Compose**. The 16GB RAM and 4 CPUs are more than enough to comfortably run the frontend, API gateway, 9 Go microservices, MongoDB, Redis, and RabbitMQ.

## 3. Step-by-Step Migration Plan

### Phase 1: VPS Provisioning & Setup
1. **Start the VPS**: Turn on the VPS (currently stopped).
2. **Install Docker**: Since the OS is Alpine Linux, we need to install Docker and Docker Compose:
   ```bash
   apk update
   apk add docker docker-cli-compose
   rc-update add docker boot
   service docker start
   ```
3. **Firewall**: Ensure ports `80` (HTTP), `443` (HTTPS), and `22` (SSH) are open.

### Phase 2: DNS Configuration
1. Point your domain to the VPS IP address (`76.13.226.235`).
2. Create the following `A` records via the Hostinger Panel (or via MCP `DNS_updateDNSRecordsV1`):
   * `A` record for `@` (suitee.com.br) -> `76.13.226.235`
   * `A` record for `api` (api.suitee.com.br) -> `76.13.226.235`

### Phase 3: Infrastructure Adaptation (Docker Compose)
Your current `docker-compose.yml` is already well-structured for local development. We will adapt it for production:
1. **Reverse Proxy**: Add an Nginx or Traefik container to handle SSL/TLS termination (Let's Encrypt) and route traffic:
   * `suitee.com.br` -> `toka-frontend:80`
   * `api.suitee.com.br` -> `gateway:8080`
2. **Data Persistence**: Ensure Docker volumes (`mongo_data`, `redis_data`, `rabbitmq_data`, `uploads_data`) are properly mapped to host directories for safe backups.

### Phase 4: Environment Variables (.env)
Create a production `.env` file on the VPS. Unlike AWS, internal services will communicate via the Docker network:
* `DATABASE_URI=mongodb://mongo:27017/?replicaSet=rs0`
* `RABBITMQ_URI=amqp://guest:guest@rabbitmq:5672/`
* `REDIS_URI=redis://redis:6379/`
* `FRONTEND_URL=https://suitee.com.br`
* `GATEWAY_URL=https://api.suitee.com.br`

### Phase 5: CI/CD Pipeline Migration (GitHub Actions)
Update `.github/workflows/deploy.yml`:
1. **Remove AWS Steps**: Delete Terraform, ECR, ECS, and S3/CloudFront deployment steps.
2. **Container Registry**: Build and push Docker images to GitHub Container Registry (GHCR) instead of Amazon ECR.
3. **Deploy Step**: Add a step that uses SSH (`appleboy/ssh-action`) to connect to the Hostinger VPS, pull the latest images from GHCR, and run `docker compose up -d`.

## 4. Next Actions
If you approve this plan, we can proceed with:
1. Writing the Traefik/Nginx reverse proxy configuration.
2. Updating the `docker-compose.yml` for production readiness.
3. Rewriting the GitHub Actions workflow (`deploy.yml`) for GHCR and Hostinger VPS.