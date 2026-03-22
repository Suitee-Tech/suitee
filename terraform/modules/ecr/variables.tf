variable "service_names" {
  description = "List of service names for ECR repositories"
  type        = list(string)
}

variable "project" {
  type    = string
  default = "toca"
}
