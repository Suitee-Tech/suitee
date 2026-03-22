variable "environment" {
  type = string
}

variable "project" {
  type    = string
  default = "toca"
}

variable "vpc_id" {
  type = string
}

variable "private_subnet_ids" {
  type = list(string)
}

variable "allowed_security_group_id" {
  type = string
}

variable "instance_type" {
  type    = string
  default = "mq.t3.micro"
}

variable "mq_username" {
  type = string
}

variable "mq_password" {
  type      = string
  sensitive = true
}
