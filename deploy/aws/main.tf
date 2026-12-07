# Smart Clinic OS — Reference AWS Mumbai (ap-south-1) Terraform Infrastructure
# Data Residency: Strictly pinned to ap-south-1 (Mumbai) for India DPDP Act 2023 & ABDM compliance.
# Usage: Supply secrets via AWS Secrets Manager / TF_VAR_* (NEVER commit credentials).

terraform {
  required_version = ">= 1.6.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.60"
    }
  }
}

provider "aws" {
  region = var.aws_region
  default_tags {
    tags = {
      Project     = "smart-clinic-os"
      Environment = var.environment
      ManagedBy   = "terraform"
      Compliance  = "DPDP-2023-ABDM"
    }
  }
}

variable "aws_region" {
  type    = string
  default = "ap-south-1"
}

variable "environment" {
  type    = string
  default = "production"
}

variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}

variable "domain_name" {
  type        = string
  description = "Primary HTTPS domain for ALB TLS certificate"
  default     = "app.smartclinicos.in"
}

variable "acm_certificate_arn" {
  type        = string
  description = "ARN of AWS ACM TLS 1.3 certificate for primary domain"
  default     = ""
}

variable "api_image" {
  type        = string
  description = "ECR image URI for Smart Clinic OS Express + Socket.IO API"
  default     = "public.ecr.aws/docker/library/node:24-alpine"
}

variable "web_image" {
  type        = string
  description = "ECR image URI for Smart Clinic OS Next.js web portal"
  default     = "public.ecr.aws/docker/library/node:24-alpine"
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.micro"
}

# --- KMS CMK FOR PHI AT-REST ENCRYPTION ---
resource "aws_kms_key" "phi_cmk" {
  description             = "Smart Clinic OS PHI encryption CMK (RDS, S3, Secrets, Logs)"
  deletion_window_in_days = 30
  enable_key_rotation     = true
}

# --- VPC & MULTI-AZ SUBNETS ---
resource "aws_vpc" "main" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true
  tags                 = { Name = "scos-${var.environment}-vpc" }
}

resource "aws_internet_gateway" "igw" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = "scos-${var.environment}-igw" }
}

resource "aws_subnet" "public" {
  count                   = 2
  vpc_id                  = aws_vpc.main.id
  cidr_block              = cidrsubnet(var.vpc_cidr, 8, count.index)
  availability_zone       = count.index == 0 ? "${var.aws_region}a" : "${var.aws_region}b"
  map_public_ip_on_launch = true
  tags                    = { Name = "scos-public-${count.index}" }
}

resource "aws_subnet" "private_app" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(var.vpc_cidr, 8, count.index + 10)
  availability_zone = count.index == 0 ? "${var.aws_region}a" : "${var.aws_region}b"
  tags              = { Name = "scos-private-app-${count.index}" }
}

resource "aws_subnet" "private_data" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(var.vpc_cidr, 8, count.index + 20)
  availability_zone = count.index == 0 ? "${var.aws_region}a" : "${var.aws_region}b"
  tags              = { Name = "scos-private-data-${count.index}" }
}

resource "aws_eip" "nat" {
  domain = "vpc"
}

resource "aws_nat_gateway" "nat" {
  allocation_id = aws_eip.nat.id
  subnet_id     = aws_subnet.public[0].id
  depends_on    = [aws_internet_gateway.igw]
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.igw.id
  }
}

resource "aws_route_table" "private" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.nat.id
  }
}

resource "aws_route_table_association" "public" {
  count          = 2
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

resource "aws_route_table_association" "private_app" {
  count          = 2
  subnet_id      = aws_subnet.private_app[count.index].id
  route_table_id = aws_route_table.private.id
}

# --- SECURITY GROUPS ---
resource "aws_security_group" "alb" {
  name   = "scos-${var.environment}-alb-sg"
  vpc_id = aws_vpc.main.id
  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_security_group" "ecs" {
  name   = "scos-${var.environment}-ecs-sg"
  vpc_id = aws_vpc.main.id
  ingress {
    from_port       = 3050
    to_port         = 5050
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_security_group" "data" {
  name   = "scos-${var.environment}-data-sg"
  vpc_id = aws_vpc.main.id
  ingress {
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.ecs.id]
  }
  ingress {
    from_port       = 6379
    to_port         = 6379
    protocol        = "tcp"
    security_groups = [aws_security_group.ecs.id]
  }
}

# --- RDS POSTGRESQL MULTI-AZ WITH SSL & PITR ---
resource "aws_db_subnet_group" "pg" {
  name       = "scos-${var.environment}-pg-subnets"
  subnet_ids = aws_subnet.private_data[*].id
}

resource "aws_db_parameter_group" "pg16" {
  name   = "scos-${var.environment}-pg16"
  family = "postgres16"
  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
}

resource "aws_db_instance" "postgres" {
  identifier                  = "scos-${var.environment}-pg"
  engine                      = "postgres"
  engine_version              = "16.4"
  instance_class              = var.db_instance_class
  allocated_storage           = 100
  max_allocated_storage       = 500
  storage_type                = "gp3"
  storage_encrypted           = true
  kms_key_id                  = aws_kms_key.phi_cmk.arn
  db_name                     = "smartclinicos"
  username                    = "scos_owner"
  manage_master_user_password = true
  multi_az                    = true
  db_subnet_group_name        = aws_db_subnet_group.pg.name
  vpc_security_group_ids      = [aws_security_group.data.id]
  parameter_group_name        = aws_db_parameter_group.pg16.name
  backup_retention_period     = 14
  deletion_protection         = true
  skip_final_snapshot         = false
  final_snapshot_identifier   = "scos-${var.environment}-final"
}

# --- ELASTICACHE REDIS (TLS + ENCRYPTED) ---
resource "aws_elasticache_subnet_group" "redis" {
  name       = "scos-${var.environment}-redis-subnets"
  subnet_ids = aws_subnet.private_data[*].id
}

resource "aws_elasticache_replication_group" "redis" {
  replication_group_id       = "scos-${var.environment}-redis"
  description                = "Smart Clinic OS Redis for BullMQ, rate limits, locks & Socket.IO adapter"
  node_type                  = var.redis_node_type
  num_cache_clusters         = 2
  port                       = 6379
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  kms_key_id                 = aws_kms_key.phi_cmk.arn
  subnet_group_name          = aws_elasticache_subnet_group.redis.name
  security_group_ids         = [aws_security_group.data.id]
  automatic_failover_enabled = true
}

# --- PRIVATE S3 PHI VAULT (EHR UPLOADS / RX PDFS / PG WAL ARCHIVES) ---
resource "aws_s3_bucket" "phi_vault" {
  bucket = "scos-${var.environment}-phi-vault-${var.aws_region}"
}

resource "aws_s3_bucket_versioning" "phi_vault" {
  bucket = aws_s3_bucket.phi_vault.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "phi_vault" {
  bucket = aws_s3_bucket.phi_vault.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.phi_cmk.arn
    }
  }
}

resource "aws_s3_bucket_public_access_block" "phi_vault" {
  bucket                  = aws_s3_bucket.phi_vault.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# --- SECRETS MANAGER CONTAINER ---
resource "aws_secretsmanager_secret" "app_runtime" {
  name       = "scos/${var.environment}/runtime-env"
  kms_key_id = aws_kms_key.phi_cmk.arn
}

# --- ECS FARGATE CLUSTER + LOGS + ALB ---
resource "aws_ecs_cluster" "main" {
  name = "scos-${var.environment}-cluster"
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/ecs/scos-${var.environment}-api"
  retention_in_days = 90
  kms_key_id        = aws_kms_key.phi_cmk.arn
}

resource "aws_lb" "main" {
  name               = "scos-${var.environment}-alb"
  load_balancer_type = "application"
  subnets            = aws_subnet.public[*].id
  security_groups    = [aws_security_group.alb.id]
}

resource "aws_lb_target_group" "api" {
  name        = "scos-${var.environment}-api-tg"
  port        = 5050
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = aws_vpc.main.id
  health_check {
    path                = "/api/v1/health"
    interval            = 30
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_lb_target_group" "web" {
  name        = "scos-${var.environment}-web-tg"
  port        = 3050
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = aws_vpc.main.id
  health_check {
    path                = "/"
    interval            = 30
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_iam_role" "ecs_task_execution" {
  name = "scos-${var.environment}-ecs-exec-role"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "ecs_exec_managed" {
  role       = aws_iam_role.ecs_task_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_ecs_task_definition" "api" {
  family                   = "scos-${var.environment}-api"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = "512"
  memory                   = "1024"
  execution_role_arn       = aws_iam_role.ecs_task_execution.arn
  container_definitions = jsonencode([{
    name      = "api"
    image     = var.api_image
    essential = true
    portMappings = [{ containerPort = 5050, protocol = "tcp" }]
    environment = [
      { name = "NODE_ENV", value = "production" },
      { name = "PORT", value = "5050" },
      { name = "DEMO_MODE", value = "false" },
      { name = "ALLOW_IN_MEMORY_REDIS_FALLBACK", value = "false" }
    ]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.api.name
        "awslogs-region"        = var.aws_region
        "awslogs-stream-prefix" = "api"
      }
    }
  }])
}

resource "aws_ecs_task_definition" "web" {
  family                   = "scos-${var.environment}-web"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = "512"
  memory                   = "1024"
  execution_role_arn       = aws_iam_role.ecs_task_execution.arn
  container_definitions = jsonencode([{
    name      = "web"
    image     = var.web_image
    essential = true
    portMappings = [{ containerPort = 3050, protocol = "tcp" }]
    environment = [
      { name = "NODE_ENV", value = "production" },
      { name = "PORT", value = "3050" }
    ]
  }])
}

resource "aws_ecs_service" "api" {
  name            = "scos-${var.environment}-api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = 2
  launch_type     = "FARGATE"
  network_configuration {
    subnets         = aws_subnet.private_app[*].id
    security_groups = [aws_security_group.ecs.id]
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 5050
  }
}

resource "aws_ecs_service" "web" {
  name            = "scos-${var.environment}-web"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.web.arn
  desired_count   = 2
  launch_type     = "FARGATE"
  network_configuration {
    subnets         = aws_subnet.private_app[*].id
    security_groups = [aws_security_group.ecs.id]
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.web.arn
    container_name   = "web"
    container_port   = 3050
  }
}

resource "aws_lb_listener" "https" {
  count             = var.acm_certificate_arn != "" ? 1 : 0
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.acm_certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.web.arn
  }
}

resource "aws_lb_listener_rule" "api_paths" {
  count        = var.acm_certificate_arn != "" ? 1 : 0
  listener_arn = aws_lb_listener.https[0].arn
  priority     = 10
  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
  condition {
    path_pattern {
      values = ["/api/*", "/socket.io/*", "/metrics"]
    }
  }
}

output "vpc_id" {
  value = aws_vpc.main.id
}

output "alb_dns_name" {
  value = aws_lb.main.dns_name
}

output "rds_endpoint" {
  value = aws_db_instance.postgres.endpoint
}

output "redis_primary_endpoint" {
  value = aws_elasticache_replication_group.redis.primary_endpoint_address
}

output "phi_s3_bucket" {
  value = aws_s3_bucket.phi_vault.bucket
}
