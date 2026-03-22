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
  description = "Security group allowed to connect to DocumentDB"
  type        = string
}

variable "instance_class" {
  type    = string
  default = "db.t3.medium"
}

variable "instance_count" {
  type    = number
  default = 1
}

variable "master_username" {
  type    = string
  default = "tocaadmin"
}

variable "master_password" {
  type      = string
  sensitive = true
}

variable "skip_final_snapshot" {
  type    = bool
  default = true
}
