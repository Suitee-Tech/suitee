resource "aws_security_group" "mq" {
  name_prefix = "${var.project}-mq-${var.environment}-"
  description = "Security group for Amazon MQ RabbitMQ"
  vpc_id      = var.vpc_id

  ingress {
    from_port       = 5671
    to_port         = 5671
    protocol        = "tcp"
    security_groups = [var.allowed_security_group_id]
  }

  ingress {
    from_port       = 443
    to_port         = 443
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
    Name = "${var.project}-mq-sg-${var.environment}"
  }
}

resource "aws_mq_broker" "main" {
  broker_name        = "${var.project}-rabbitmq-${var.environment}"
  engine_type        = "RabbitMQ"
  engine_version     = "3.13"
  host_instance_type = var.instance_type
  deployment_mode    = "SINGLE_INSTANCE"
  publicly_accessible = false
  subnet_ids         = [var.private_subnet_ids[0]]
  security_groups    = [aws_security_group.mq.id]
  auto_minor_version_upgrade = true

  user {
    username = var.mq_username
    password = var.mq_password
  }

  tags = {
    Name = "${var.project}-rabbitmq-${var.environment}"
  }
}
