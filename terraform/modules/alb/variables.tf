variable "environment" {
  description = "The deployment environment (e.g. dev, staging, prod)"
  type        = string
}

variable "project" {
  description = "The project name"
  type        = string
}

variable "vpc_id" {
  description = "The VPC ID"
  type        = string
}

variable "public_subnet_ids" {
  description = "List of public subnet IDs for the ALB"
  type        = list(string)
}

variable "target_port" {
  description = "The port the target group forwards traffic to"
  type        = number
  default     = 8080
}

variable "health_check_path" {
  description = "The health check path for the target group"
  type        = string
  default     = "/health"
}
