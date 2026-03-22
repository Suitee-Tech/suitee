variable "aws_region" {
  description = "AWS region to deploy to"
  type        = string
  default     = "us-east-1"
}

variable "project" {
  description = "Project name used for resource naming and tagging"
  type        = string
  default     = "toca"
}

variable "environment" {
  description = "Deployment environment (staging or production)"
  type        = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "Environment must be 'staging' or 'production'."
  }
}

# VPC
variable "vpc_cidr" {
  description = "CIDR block for the VPC"
  type        = string
  default     = "10.0.0.0/16"
}

variable "nat_gateway_count" {
  description = "Number of NAT gateways (1 for staging, 2 for production HA)"
  type        = number
  default     = 1
}

# ECS
variable "service_cpu" {
  description = "CPU units for each ECS service (256 = 0.25 vCPU)"
  type        = number
  default     = 256
}

variable "service_memory" {
  description = "Memory (MB) for each ECS service"
  type        = number
  default     = 512
}

variable "desired_count" {
  description = "Number of tasks per ECS service"
  type        = number
  default     = 1
}

variable "image_tag" {
  description = "Docker image tag to deploy (e.g., git SHA)"
  type        = string
  default     = "latest"
}

# DocumentDB
variable "documentdb_instance_class" {
  description = "DocumentDB instance class"
  type        = string
  default     = "db.t3.medium"
}

variable "documentdb_instance_count" {
  description = "Number of DocumentDB instances"
  type        = number
  default     = 1
}

variable "documentdb_master_username" {
  description = "DocumentDB master username"
  type        = string
  default     = "tocaadmin"
}

variable "documentdb_master_password" {
  description = "DocumentDB master password"
  type        = string
  sensitive   = true
}

# ElastiCache
variable "elasticache_node_type" {
  description = "ElastiCache Redis node type"
  type        = string
  default     = "cache.t3.micro"
}

variable "elasticache_num_nodes" {
  description = "Number of ElastiCache nodes"
  type        = number
  default     = 1
}

# Amazon MQ
variable "mq_instance_type" {
  description = "Amazon MQ broker instance type"
  type        = string
  default     = "mq.t3.micro"
}

variable "mq_username" {
  description = "Amazon MQ admin username"
  type        = string
  default     = "tocaadmin"
}

variable "mq_password" {
  description = "Amazon MQ admin password"
  type        = string
  sensitive   = true
}

# Secrets
variable "jwt_secret" {
  description = "JWT signing secret"
  type        = string
  sensitive   = true
}
