variable "environment" {
  description = "The deployment environment (e.g. dev, staging, prod)"
  type        = string
}

variable "project" {
  description = "The project name"
  type        = string
}

variable "vpc_id" {
  description = "The VPC ID for the Cloud Map namespace"
  type        = string
}
