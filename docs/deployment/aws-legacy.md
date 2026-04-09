> **⚠️ LEGACY — Este documento descreve um path AWS/Terraform não utilizado em produção. Mantido como referência histórica. Para deploy atual, ver [hostinger.md](./hostinger.md).**

# TOCA Platform - AWS Deployment Guide

## Prerequisites

### 1. AWS Account

Create an AWS account at <https://aws.amazon.com> if you don't have one.

### 2. Install Tools

```bash
# AWS CLI
brew install awscli

# Terraform
brew install terraform

# Verify installations
aws --version
terraform version
```

### 3. Configure AWS CLI

Create an IAM user in the AWS Console with `AdministratorAccess` policy, then:

```bash
aws configure
# Enter your Access Key ID, Secret Access Key, region (us-east-1), output format (json)

# Verify
aws sts get-caller-identity
```

## Initial Setup (One-time)

### 1. Create Terraform State Backend

```bash
# Create S3 bucket for state
aws s3api create-bucket \
  --bucket toca-terraform-state \
  --region us-east-1

# Enable versioning
aws s3api put-bucket-versioning \
  --bucket toca-terraform-state \
  --versioning-configuration Status=Enabled

# Create DynamoDB table for state locking
aws dynamodb create-table \
  --table-name toca-terraform-locks \
  --attribute-definitions AttributeName=LockID,AttributeType=S \
  --key-schema AttributeName=LockID,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST \
  --region us-east-1
```

### 2. Create ECR Repositories and Push Initial Images

```Shell
cd terraform

# Initialize Terraform
terraform init -backend-config="key=staging/terraform.tfstate"

# Apply only ECR module first
terraform apply \
  -var-file=envs/staging.tfvars \
  -var="documentdb_master_password=CHANGE_ME_staging_2024" \
  -var="mq_password=CHANGE_ME_mq_2024" \
  -var="jwt_secret=CHANGE_ME_jwt_secret_2024" \
  -target=module.ecr

# Get ECR login
AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin $AWS_ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com

# Build and push all images (from project root)
cd ..
for service in gateway toca-auth toca-core toca-financial toca-crm toca-deal toca-comm toca-ops toca-calendar; do
  echo "Building $service..."
  docker build -f $service/Dockerfile -t $AWS_ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/toca-$service:latest .
  docker push $AWS_ACCOUNT_ID.dkr.ecr.us-east-1.amazonaws.com/toca-$service:latest
done
```

## Deploy Staging

```bash
cd terraform

# Initialize (if not already done)
terraform init -backend-config="key=staging/terraform.tfstate"

# Plan
terraform plan \
  -var-file=envs/staging.tfvars \
  -var="documentdb_master_password=CHANGE_ME_staging_2024" \
  -var="mq_password=CHANGE_ME_mq_2024" \
  -var="jwt_secret=CHANGE_ME_jwt_secret_2024" \
  -out=staging.tfplan

# Apply (takes ~15-20 minutes for first deployment)
terraform apply staging.tfplan

# Note the outputs:
# - alb_dns_name: Your API endpoint
# - cloudfront_domain_name: Your frontend URL
# - frontend_bucket_name: S3 bucket for frontend
```

### Deploy Frontend

```bash
# Build frontend with the ALB URL
cd ../toka
ALB_DNS=$(cd ../terraform && terraform output -raw alb_dns_name)
VITE_API_URL="http://$ALB_DNS/api/v1" npm run build

# Upload to S3
BUCKET=$(cd ../terraform && terraform output -raw frontend_bucket_name)
aws s3 sync dist/ s3://$BUCKET/ --delete

# Invalidate CloudFront cache
CF_DIST=$(cd ../terraform && terraform output -raw cloudfront_distribution_id)
aws cloudfront create-invalidation --distribution-id $CF_DIST --paths "/*"
```

## Deploy Production

```bash
cd terraform

# Re-initialize with production state key
terraform init -backend-config="key=production/terraform.tfstate" -reconfigure

# Plan
terraform plan \
  -var-file=envs/production.tfvars \
  -var="documentdb_master_password=CHANGE_ME_production_2024" \
  -var="mq_password=CHANGE_ME_mq_production_2024" \
  -var="jwt_secret=CHANGE_ME_jwt_production_2024" \
  -out=production.tfplan

# Apply
terraform apply production.tfplan
```

## CI/CD Setup (GitHub Actions)

### 1. Create GitHub OIDC Provider in AWS

```bash
# Create OIDC provider
aws iam create-open-id-connect-provider \
  --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com \
  --thumbprint-list 6938fd4d98bab03faadb97b34396831e3780aea1
```

### 2. Create IAM Role for GitHub Actions

Create a file `github-actions-trust-policy.json`:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {
      "Federated": "arn:aws:iam::YOUR_ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com"
    },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com"
      },
      "StringLike": {
        "token.actions.githubusercontent.com:sub": "repo:YOUR_ORG/toca:*"
      }
    }
  }]
}
```

```bash
# Create role
aws iam create-role \
  --role-name toca-github-actions \
  --assume-role-policy-document file://github-actions-trust-policy.json

# Attach policy (scope down for production)
aws iam attach-role-policy \
  --role-name toca-github-actions \
  --policy-arn arn:aws:iam::aws:policy/AdministratorAccess
```

### 3. Configure GitHub Repository

In GitHub repo Settings > Environments, create:

**`staging`** **environment:**

- No protection rules (auto-deploy)

**`production`** **environment:**

- Required reviewers: add team leads

**For both environments, add these secrets:**

- `AWS_ROLE_ARN`: The ARN of the IAM role created above
- `DOCUMENTDB_PASSWORD`: DocumentDB master password
- `MQ_PASSWORD`: Amazon MQ password
- `JWT_SECRET`: JWT signing secret

**For both environments, add these variables:**

- `API_URL`: The ALB DNS name (e.g., `http://toca-staging-alb-xxxxx.us-east-1.elb.amazonaws.com/api/v1`)

## Verification

```bash
# Check ECS services
aws ecs list-services --cluster toca-staging

# Check service health
ALB_DNS=$(cd terraform && terraform output -raw alb_dns_name)
curl http://$ALB_DNS/health

# View logs
aws logs tail /ecs/toca-gateway-staging --follow
aws logs tail /ecs/toca-auth-staging --follow

# Open frontend
CF_URL=$(cd terraform && terraform output -raw cloudfront_domain_name)
echo "Frontend: https://$CF_URL"
```

## Cost Management

### Staging (\~$230/month)

- ECS Fargate: \~$80
- DocumentDB: \~$55
- NAT Gateway: \~$35
- ALB: \~$20
- Amazon MQ: \~$20
- ElastiCache: \~$12
- Other: \~$8

### Tear Down (when not in use)

```bash
cd terraform
terraform init -backend-config="key=staging/terraform.tfstate"
terraform destroy -var-file=envs/staging.tfvars \
  -var="documentdb_master_password=x" \
  -var="mq_password=x" \
  -var="jwt_secret=x"
```

## Architecture

```
                    ┌─────────────┐
                    │  CloudFront │ ← Frontend (S3)
                    └──────┬──────┘
                           │
Internet ──► ALB ──► Gateway (ECS Fargate)
                      │  │  │  │  │  │  │  │
              ┌───────┘  │  │  │  │  │  │  └───────┐
              ▼          ▼  ▼  ▼  ▼  ▼  ▼          ▼
           Auth    Core Fin CRM Deal Comm Ops  Calendar
           (ECS)   (ECS services in private subnets)
              │       │              │
              ▼       ▼              ▼
           ┌─────┐ ┌──────┐    ┌──────────┐
           │Redis│ │DocDB │    │Amazon MQ │
           └─────┘ └──────┘    └──────────┘
           (Private subnets - no public access)
```
