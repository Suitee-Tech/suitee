output "cluster_id" {
  description = "The ID of the ECS cluster"
  value       = aws_ecs_cluster.this.id
}

output "cluster_name" {
  description = "The name of the ECS cluster"
  value       = aws_ecs_cluster.this.name
}

output "service_discovery_namespace_id" {
  description = "The ID of the Cloud Map namespace"
  value       = aws_service_discovery_private_dns_namespace.this.id
}

output "service_discovery_namespace_name" {
  description = "The name of the Cloud Map namespace"
  value       = aws_service_discovery_private_dns_namespace.this.name
}
