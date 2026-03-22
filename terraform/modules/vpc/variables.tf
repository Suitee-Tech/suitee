variable "vpc_cidr" {
  description = "CIDR block for the VPC"
  type        = string
  default     = "10.0.0.0/16"
}

variable "environment" {
  type = string
}

variable "project" {
  type    = string
  default = "toca"
}

variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "nat_gateway_count" {
  description = "Number of NAT gateways"
  type        = number
  default     = 1
}
