variable "environment" {
  type = string
}

variable "project" {
  type    = string
  default = "toca"
}

variable "jwt_secret" {
  type      = string
  sensitive = true
}

variable "database_uri" {
  type      = string
  sensitive = true
}

variable "redis_uri" {
  type      = string
  sensitive = true
}

variable "rabbitmq_uri" {
  type      = string
  sensitive = true
}
