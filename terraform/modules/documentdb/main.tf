resource "aws_docdb_subnet_group" "main" {
  name       = "${var.project}-docdb-${var.environment}"
  subnet_ids = var.private_subnet_ids

  tags = {
    Name = "${var.project}-docdb-subnet-${var.environment}"
  }
}

resource "aws_security_group" "docdb" {
  name_prefix = "${var.project}-docdb-${var.environment}-"
  description = "Security group for DocumentDB"
  vpc_id      = var.vpc_id

  ingress {
    from_port       = 27017
    to_port         = 27017
    protocol        = "tcp"
    security_groups = [var.allowed_security_group_id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "${var.project}-docdb-sg-${var.environment}"
  }
}

resource "aws_docdb_cluster_parameter_group" "main" {
  family = "docdb5.0"
  name   = "${var.project}-docdb-params-${var.environment}"

  parameter {
    name  = "tls"
    value = "enabled"
  }

  tags = {
    Name = "${var.project}-docdb-params-${var.environment}"
  }
}

resource "aws_docdb_cluster" "main" {
  cluster_identifier              = "${var.project}-${var.environment}"
  engine                          = "docdb"
  master_username                 = var.master_username
  master_password                 = var.master_password
  db_subnet_group_name            = aws_docdb_subnet_group.main.name
  db_cluster_parameter_group_name = aws_docdb_cluster_parameter_group.main.name
  vpc_security_group_ids          = [aws_security_group.docdb.id]
  backup_retention_period         = 7
  skip_final_snapshot             = var.skip_final_snapshot
  storage_encrypted               = true

  tags = {
    Name = "${var.project}-docdb-${var.environment}"
  }
}

resource "aws_docdb_cluster_instance" "main" {
  count              = var.instance_count
  identifier         = "${var.project}-${var.environment}-${count.index}"
  cluster_identifier = aws_docdb_cluster.main.id
  instance_class     = var.instance_class

  tags = {
    Name = "${var.project}-docdb-instance-${count.index}-${var.environment}"
  }
}
