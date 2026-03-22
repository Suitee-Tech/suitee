environment = "staging"
aws_region  = "us-east-1"

# VPC
vpc_cidr          = "10.0.0.0/16"
nat_gateway_count = 1

# ECS
service_cpu   = 256
service_memory = 512
desired_count = 1

# DocumentDB
documentdb_instance_class = "db.t3.medium"
documentdb_instance_count = 1

# ElastiCache
elasticache_node_type = "cache.t3.micro"
elasticache_num_nodes = 1

# Amazon MQ
mq_instance_type = "mq.t3.micro"
