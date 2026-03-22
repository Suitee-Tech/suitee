variable "service_name" {
  description = "The name of the microservice"
  type        = string
}

variable "environment" {
  description = "The deployment environment (e.g. dev, staging, prod)"
  type        = string
}

variable "project" {
  description = "The project name"
  type        = string
}

variable "cluster_id" {
  description = "The ECS cluster ID to deploy the service into"
  type        = string
}

variable "image" {
  description = "The container image URI"
  type        = string
}

variable "container_port" {
  description = "The port the container listens on"
  type        = number
}

variable "cpu" {
  description = "The CPU units for the task (1 vCPU = 1024)"
  type        = number
  default     = 256
}

variable "memory" {
  description = "The memory in MiB for the task"
  type        = number
  default     = 512
}

variable "desired_count" {
  description = "The desired number of task instances"
  type        = number
  default     = 1
}

variable "private_subnet_ids" {
  description = "List of private subnet IDs for the service"
  type        = list(string)
}

variable "security_group_id" {
  description = "The security group ID for the service"
  type        = string
}

variable "execution_role_arn" {
  description = "The ARN of the ECS task execution IAM role"
  type        = string
}

variable "task_role_arn" {
  description = "The ARN of the ECS task IAM role"
  type        = string
}

variable "environment_variables" {
  description = "Map of environment variables to pass to the container"
  type        = map(string)
  default     = {}
}

variable "secrets" {
  description = "Map of secrets to inject into the container (name => Secrets Manager ARN)"
  type        = map(string)
  default     = {}
}

variable "attach_to_alb" {
  description = "Whether to attach the service to an ALB target group"
  type        = bool
  default     = false
}

variable "target_group_arn" {
  description = "The ARN of the ALB target group (required if attach_to_alb is true)"
  type        = string
  default     = ""
}

variable "service_discovery_namespace_id" {
  description = "The Cloud Map namespace ID for Service Connect"
  type        = string
}

variable "health_check_path" {
  description = "The health check path for the service"
  type        = string
  default     = "/health"
}
