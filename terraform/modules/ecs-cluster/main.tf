resource "aws_ecs_cluster" "this" {
  name = "${var.project}-${var.environment}"

  setting {
    name  = "containerInsights"
    value = "enabled"
  }

  tags = {
    Environment = var.environment
    Project     = var.project
  }
}

resource "aws_ecs_cluster_capacity_providers" "this" {
  cluster_name = aws_ecs_cluster.this.name

  capacity_providers = ["FARGATE", "FARGATE_SPOT"]

  default_capacity_provider_strategy {
    base              = 1
    weight            = 100
    capacity_provider = "FARGATE"
  }
}

resource "aws_service_discovery_private_dns_namespace" "this" {
  name        = "${var.project}-${var.environment}.local"
  description = "Service discovery namespace for ${var.project}-${var.environment}"
  vpc         = var.vpc_id

  tags = {
    Environment = var.environment
    Project     = var.project
  }
}
