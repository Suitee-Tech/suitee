environment = "production"
aws_region  = "us-east-1"

# VPC
vpc_cidr          = "10.1.0.0/16"
nat_gateway_count = 2

# ECS
service_cpu   = 512
service_memory = 1024
desired_count = 2

# DocumentDB
documentdb_instance_class = "db.r5.large"
documentdb_instance_count = 2

# ElastiCache
elasticache_node_type = "cache.t3.small"
elasticache_num_nodes = 2

# Amazon MQ
mq_instance_type = "mq.m5.large"
