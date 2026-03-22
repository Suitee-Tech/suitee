locals {
  service_names = [
    "gateway",
    "toca-auth",
    "toca-core",
    "toca-financial",
    "toca-crm",
    "toca-deal",
    "toca-comm",
    "toca-ops",
    "toca-calendar",
  ]

  # Service port mapping
  service_ports = {
    gateway        = 8080
    toca-auth      = 8081
    toca-core      = 8082
    toca-financial = 8083
    toca-crm       = 8084
    toca-deal      = 8085
    toca-comm      = 8086
    toca-ops       = 8087
    toca-calendar  = 8088
  }

  # Database names per service
  service_db_names = {
    toca-auth      = "toca_auth"
    toca-core      = "toca_core"
    toca-financial = "toca_financial"
    toca-crm       = "toca_crm"
    toca-deal      = "toca_deal"
    toca-comm      = "toca_comm"
    toca-ops       = "toca_ops"
    toca-calendar  = "toca_calendar"
  }

  # Services that use RabbitMQ
  rabbitmq_services = toset(["toca-core", "toca-deal", "toca-comm"])

  # DocumentDB connection string (TLS required)
  documentdb_uri = "mongodb://${var.documentdb_master_username}:${var.documentdb_master_password}@${module.documentdb.cluster_endpoint}:${module.documentdb.port}/?tls=true&tlsCAFile=/app/rds-combined-ca-bundle.pem&replicaSet=rs0&readPreference=secondaryPreferred&retryWrites=false"

  # Redis URI
  redis_uri = "redis://${module.elasticache.primary_endpoint}:${module.elasticache.port}"

  # RabbitMQ URI (AMQPS from Amazon MQ)
  rabbitmq_uri = "amqps://${var.mq_username}:${var.mq_password}@${replace(replace(module.amazon_mq.broker_endpoints, "amqps://", ""), "/", "")}"

  # Service discovery namespace
  namespace = module.ecs_cluster.service_discovery_namespace_name

  # Common env vars for backend services (not gateway)
  backend_common_env = {
    APP_ENV  = var.environment
    APP_MODE = var.environment == "production" ? "release" : "debug"
  }

  # Gateway environment variables pointing to Service Connect endpoints
  gateway_env = {
    PORT                  = tostring(local.service_ports["gateway"])
    AUTH_SERVICE_URL      = "http://toca-auth.${local.namespace}:8081"
    CORE_SERVICE_URL      = "http://toca-core.${local.namespace}:8082"
    FINANCIAL_SERVICE_URL = "http://toca-financial.${local.namespace}:8083"
    CRM_SERVICE_URL       = "http://toca-crm.${local.namespace}:8084"
    DEAL_SERVICE_URL      = "http://toca-deal.${local.namespace}:8085"
    COMM_SERVICE_URL      = "http://toca-comm.${local.namespace}:8086"
    OPS_SERVICE_URL       = "http://toca-ops.${local.namespace}:8087"
    CALENDAR_SERVICE_URL  = "http://toca-calendar.${local.namespace}:8088"
  }
}

# ─────────────────────────────────────────────
# ECR Repositories (shared across environments)
# ─────────────────────────────────────────────
module "ecr" {
  source        = "./modules/ecr"
  service_names = local.service_names
  project       = var.project
}

# ─────────────────────────────────────────────
# VPC & Networking
# ─────────────────────────────────────────────
module "vpc" {
  source            = "./modules/vpc"
  environment       = var.environment
  project           = var.project
  vpc_cidr          = var.vpc_cidr
  aws_region        = var.aws_region
  nat_gateway_count = var.nat_gateway_count
}

# ─────────────────────────────────────────────
# Secrets Manager
# ─────────────────────────────────────────────
module "secrets" {
  source       = "./modules/secrets"
  environment  = var.environment
  project      = var.project
  jwt_secret   = var.jwt_secret
  database_uri = local.documentdb_uri
  redis_uri    = local.redis_uri
  rabbitmq_uri = local.rabbitmq_uri
}

# ─────────────────────────────────────────────
# DocumentDB (MongoDB-compatible)
# ─────────────────────────────────────────────
module "documentdb" {
  source                     = "./modules/documentdb"
  environment                = var.environment
  project                    = var.project
  vpc_id                     = module.vpc.vpc_id
  private_subnet_ids         = module.vpc.private_subnet_ids
  allowed_security_group_id  = aws_security_group.ecs_services.id
  instance_class             = var.documentdb_instance_class
  instance_count             = var.documentdb_instance_count
  master_username            = var.documentdb_master_username
  master_password            = var.documentdb_master_password
}

# ─────────────────────────────────────────────
# ElastiCache (Redis)
# ─────────────────────────────────────────────
module "elasticache" {
  source                    = "./modules/elasticache"
  environment               = var.environment
  project                   = var.project
  vpc_id                    = module.vpc.vpc_id
  private_subnet_ids        = module.vpc.private_subnet_ids
  allowed_security_group_id = aws_security_group.ecs_services.id
  node_type                 = var.elasticache_node_type
  num_cache_nodes           = var.elasticache_num_nodes
}

# ─────────────────────────────────────────────
# Amazon MQ (RabbitMQ)
# ─────────────────────────────────────────────
module "amazon_mq" {
  source                    = "./modules/amazon-mq"
  environment               = var.environment
  project                   = var.project
  vpc_id                    = module.vpc.vpc_id
  private_subnet_ids        = module.vpc.private_subnet_ids
  allowed_security_group_id = aws_security_group.ecs_services.id
  instance_type             = var.mq_instance_type
  mq_username               = var.mq_username
  mq_password               = var.mq_password
}

# ─────────────────────────────────────────────
# ALB (public-facing, routes to gateway only)
# ─────────────────────────────────────────────
module "alb" {
  source            = "./modules/alb"
  environment       = var.environment
  project           = var.project
  vpc_id            = module.vpc.vpc_id
  public_subnet_ids = module.vpc.public_subnet_ids
}

# ─────────────────────────────────────────────
# ECS Cluster
# ─────────────────────────────────────────────
module "ecs_cluster" {
  source      = "./modules/ecs-cluster"
  environment = var.environment
  project     = var.project
  vpc_id      = module.vpc.vpc_id
}

# ─────────────────────────────────────────────
# Security Group for ECS Services
# ─────────────────────────────────────────────
resource "aws_security_group" "ecs_services" {
  name_prefix = "${var.project}-ecs-${var.environment}-"
  description = "Security group for ECS services"
  vpc_id      = module.vpc.vpc_id

  # Allow all traffic within the security group (inter-service communication)
  ingress {
    from_port = 0
    to_port   = 65535
    protocol  = "tcp"
    self      = true
  }

  # Allow traffic from ALB to gateway
  ingress {
    from_port       = 8080
    to_port         = 8080
    protocol        = "tcp"
    security_groups = [module.alb.alb_security_group_id]
  }

  # Allow all outbound
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${var.project}-ecs-services-${var.environment}"
  }
}

# ─────────────────────────────────────────────
# IAM Roles for ECS
# ─────────────────────────────────────────────
resource "aws_iam_role" "ecs_execution" {
  name = "${var.project}-ecs-execution-${var.environment}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action = "sts:AssumeRole"
      Effect = "Allow"
      Principal = {
        Service = "ecs-tasks.amazonaws.com"
      }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "ecs_execution_policy" {
  role       = aws_iam_role.ecs_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "ecs_execution_secrets" {
  name = "secrets-access"
  role = aws_iam_role.ecs_execution.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = values(module.secrets.secret_arns)
    }]
  })
}

resource "aws_iam_role" "ecs_task" {
  name = "${var.project}-ecs-task-${var.environment}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action = "sts:AssumeRole"
      Effect = "Allow"
      Principal = {
        Service = "ecs-tasks.amazonaws.com"
      }
    }]
  })
}

# ─────────────────────────────────────────────
# ECS Services - Gateway
# ─────────────────────────────────────────────
module "ecs_gateway" {
  source = "./modules/ecs-service"

  service_name                 = "gateway"
  environment                  = var.environment
  project                      = var.project
  cluster_id                   = module.ecs_cluster.cluster_id
  image                        = "${module.ecr.repository_urls["gateway"]}:${var.image_tag}"
  container_port               = local.service_ports["gateway"]
  cpu                          = var.service_cpu
  memory                       = var.service_memory
  desired_count                = var.desired_count
  private_subnet_ids           = module.vpc.private_subnet_ids
  security_group_id            = aws_security_group.ecs_services.id
  execution_role_arn           = aws_iam_role.ecs_execution.arn
  task_role_arn                = aws_iam_role.ecs_task.arn
  service_discovery_namespace_id = module.ecs_cluster.service_discovery_namespace_id
  attach_to_alb                = true
  target_group_arn             = module.alb.target_group_arn
  health_check_path            = "/health"

  environment_variables = local.gateway_env
  secrets               = {}
}

# ─────────────────────────────────────────────
# ECS Services - Backend (auth, core, financial, crm, deal, comm, ops, calendar)
# ─────────────────────────────────────────────
module "ecs_backend" {
  source   = "./modules/ecs-service"
  for_each = local.service_db_names

  service_name                 = each.key
  environment                  = var.environment
  project                      = var.project
  cluster_id                   = module.ecs_cluster.cluster_id
  image                        = "${module.ecr.repository_urls[each.key]}:${var.image_tag}"
  container_port               = local.service_ports[each.key]
  cpu                          = var.service_cpu
  memory                       = var.service_memory
  desired_count                = var.desired_count
  private_subnet_ids           = module.vpc.private_subnet_ids
  security_group_id            = aws_security_group.ecs_services.id
  execution_role_arn           = aws_iam_role.ecs_execution.arn
  task_role_arn                = aws_iam_role.ecs_task.arn
  service_discovery_namespace_id = module.ecs_cluster.service_discovery_namespace_id

  environment_variables = merge(
    local.backend_common_env,
    {
      PORT          = tostring(local.service_ports[each.key])
      DATABASE_NAME = each.value
    }
  )

  secrets = merge(
    {
      DATABASE_URI = module.secrets.secret_arns["database-uri"]
      JWT_SECRET   = module.secrets.secret_arns["jwt-secret"]
      REDIS_URI    = module.secrets.secret_arns["redis-uri"]
    },
    contains(local.rabbitmq_services, each.key) ? {
      RABBITMQ_URI = module.secrets.secret_arns["rabbitmq-uri"]
    } : {}
  )
}

# ─────────────────────────────────────────────
# Frontend (S3 + CloudFront)
# ─────────────────────────────────────────────
module "frontend" {
  source      = "./modules/s3-cloudfront"
  environment = var.environment
  project     = var.project
}
