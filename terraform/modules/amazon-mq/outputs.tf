output "broker_endpoints" {
  description = "AMQPS endpoint for RabbitMQ"
  value       = aws_mq_broker.main.instances[0].endpoints[0]
}

output "broker_id" {
  value = aws_mq_broker.main.id
}
