resource "aws_cloudwatch_log_group" "this" {
  name              = "/ecs/${var.project}-${var.service_name}-${var.environment}"
  retention_in_days = 30

  tags = {
    Environment = var.environment
    Project     = var.project
    Service     = var.service_name
  }
}

resource "aws_ecs_task_definition" "this" {
  family                   = "${var.project}-${var.service_name}-${var.environment}"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = var.cpu
  memory                   = var.memory
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = var.task_role_arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode([
    {
      name      = var.service_name
      image     = var.image
      essential = true

      portMappings = [
        {
          name          = var.service_name
          containerPort = var.container_port
          hostPort      = var.container_port
          protocol      = "tcp"
        }
      ]

      environment = [
        for key, value in var.environment_variables : {
          name  = key
          value = value
        }
      ]

      secrets = [
        for key, value_from in var.secrets : {
          name      = key
          valueFrom = value_from
        }
      ]

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.this.name
          "awslogs-region"        = data.aws_region.current.name
          "awslogs-stream-prefix" = "ecs"
        }
      }
    }
  ])

  tags = {
    Environment = var.environment
    Project     = var.project
    Service     = var.service_name
  }
}

data "aws_region" "current" {}

resource "aws_ecs_service" "this" {
  name            = "${var.project}-${var.service_name}-${var.environment}"
  cluster         = var.cluster_id
  task_definition = aws_ecs_task_definition.this.arn
  desired_count   = var.desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets         = var.private_subnet_ids
    security_groups = [var.security_group_id]
  }

  service_connect_configuration {
    enabled   = true
    namespace = var.service_discovery_namespace_id

    service {
      port_name = var.service_name

      client_alias {
        port     = var.container_port
        dns_name = var.service_name
      }
    }
  }

  dynamic "load_balancer" {
    for_each = var.attach_to_alb ? [1] : []

    content {
      target_group_arn = var.target_group_arn
      container_name   = var.service_name
      container_port   = var.container_port
    }
  }

  tags = {
    Environment = var.environment
    Project     = var.project
    Service     = var.service_name
  }
}
