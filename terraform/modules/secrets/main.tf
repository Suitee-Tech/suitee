locals {
  secrets = {
    "jwt-secret"   = var.jwt_secret
    "database-uri" = var.database_uri
    "redis-uri"    = var.redis_uri
    "rabbitmq-uri" = var.rabbitmq_uri
  }
}

resource "aws_secretsmanager_secret" "main" {
  for_each = local.secrets

  name                    = "${var.project}/${var.environment}/${each.key}"
  recovery_window_in_days = 0

  tags = {
    Name = "${var.project}-${each.key}-${var.environment}"
  }
}

resource "aws_secretsmanager_secret_version" "main" {
  for_each = local.secrets

  secret_id     = aws_secretsmanager_secret.main[each.key].id
  secret_string = each.value
}
