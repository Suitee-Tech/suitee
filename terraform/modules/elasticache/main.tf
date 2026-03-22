resource "aws_elasticache_subnet_group" "main" {
  name       = "${var.project}-redis-${var.environment}"
  subnet_ids = var.private_subnet_ids

  tags = {
    Name = "${var.project}-redis-subnet-${var.environment}"
  }
}

resource "aws_security_group" "redis" {
  name_prefix = "${var.project}-redis-${var.environment}-"
  description = "Security group for ElastiCache Redis"
  vpc_id      = var.vpc_id

  ingress {
    from_port       = 6379
    to_port         = 6379
    protocol        = "tcp"
    security_groups = [var.allowed_security_group_id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${var.project}-redis-sg-${var.environment}"
  }
}

resource "aws_elasticache_replication_group" "main" {
  replication_group_id = "${var.project}-redis-${var.environment}"
  description          = "Redis for ${var.project} ${var.environment}"
  node_type            = var.node_type
  num_cache_clusters   = var.num_cache_nodes
  engine_version       = "7.1"
  port                 = 6379
  subnet_group_name    = aws_elasticache_subnet_group.main.name
  security_group_ids   = [aws_security_group.redis.id]

  automatic_failover_enabled = var.num_cache_nodes > 1

  tags = {
    Name = "${var.project}-redis-${var.environment}"
  }
}
