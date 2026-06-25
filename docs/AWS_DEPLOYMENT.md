# MedPortal — AWS Production Deployment Guide

## Architecture on AWS

```
                        ┌──────────────────────────────────────┐
                        │           AWS Account                │
                        │                                      │
Internet ──► Route 53 ──► ACM (SSL) ──► ALB (HTTPS :443)      │
                        │       │                              │
                        │  ┌────▼──────────────────────┐      │
                        │  │       ECS Fargate          │      │
                        │  │  ┌──────────┐ ┌─────────┐ │      │
                        │  │  │ Frontend │ │  API    │ │      │
                        │  │  │ Task     │ │  Task   │ │      │
                        │  │  └──────────┘ └────┬────┘ │      │
                        │  └───────────────────-┼──────┘      │
                        │                       │              │
                        │  ┌────────────────────▼──────────┐  │
                        │  │  Private Subnet                │  │
                        │  │  ┌──────────┐  ┌───────────┐  │  │
                        │  │  │ RDS PG   │  │ ElastiCache│  │  │
                        │  │  │ Multi-AZ │  │ Redis      │  │  │
                        │  │  │ Encrypted│  │ Encrypted  │  │  │
                        │  │  └──────────┘  └───────────┘  │  │
                        │  └───────────────────────────────┘  │
                        │                                      │
                        │  Secrets Manager  |  CloudTrail      │
                        │  KMS (CMK)        |  CloudWatch Logs │
                        └──────────────────────────────────────┘
```

## Step-by-Step Deployment

### 1. Prerequisites
```bash
aws configure
# Install: aws-cli v2, docker, terraform (optional)
export AWS_REGION=us-east-1
export APP_NAME=medportal
export ECR_REGISTRY=$(aws sts get-caller-identity --query Account --output text).dkr.ecr.$AWS_REGION.amazonaws.com
```

### 2. ECR — Push Docker Images
```bash
# Create repos
aws ecr create-repository --repository-name medportal/frontend
aws ecr create-repository --repository-name medportal/backend

# Authenticate
aws ecr get-login-password | docker login --username AWS --password-stdin $ECR_REGISTRY

# Build and push backend
cd backend
docker build --target production -t medportal/backend .
docker tag medportal/backend:latest $ECR_REGISTRY/medportal/backend:latest
docker push $ECR_REGISTRY/medportal/backend:latest

# Build and push frontend
cd ../frontend
docker build --target production -t medportal/frontend .
docker tag medportal/frontend:latest $ECR_REGISTRY/medportal/frontend:latest
docker push $ECR_REGISTRY/medportal/frontend:latest
```

### 3. Secrets Manager — Store Sensitive Config
```bash
aws secretsmanager create-secret --name medportal/prod \
  --secret-string '{
    "DB_PASSWORD":         "...",
    "JWT_ACCESS_SECRET":   "...",
    "JWT_REFRESH_SECRET":  "...",
    "AES_ENCRYPTION_KEY":  "...",
    "REDIS_PASSWORD":      "..."
  }'
```

### 4. RDS PostgreSQL (Multi-AZ, Encrypted)
```bash
aws rds create-db-instance \
  --db-instance-identifier medportal-prod \
  --db-instance-class db.t3.medium \
  --engine postgres \
  --engine-version "16.2" \
  --master-username medportal_user \
  --master-user-password "$(aws secretsmanager get-secret-value --secret-id medportal/prod --query SecretString --output text | jq -r .DB_PASSWORD)" \
  --allocated-storage 100 \
  --storage-type gp3 \
  --storage-encrypted \
  --kms-key-id alias/aws/rds \
  --multi-az \
  --backup-retention-period 30 \
  --enable-performance-insights \
  --deletion-protection \
  --no-publicly-accessible
```

### 5. ElastiCache Redis (Encrypted)
```bash
aws elasticache create-replication-group \
  --replication-group-id medportal-redis \
  --replication-group-description "MedPortal Redis" \
  --num-cache-clusters 2 \
  --cache-node-type cache.t3.small \
  --engine redis \
  --engine-version "7.0" \
  --at-rest-encryption-enabled \
  --transit-encryption-enabled \
  --auth-token "$(openssl rand -hex 32)"
```

### 6. ECS Fargate Task Definition
```json
{
  "family": "medportal-api",
  "networkMode": "awsvpc",
  "requiresCompatibilities": ["FARGATE"],
  "cpu": "512",
  "memory": "1024",
  "executionRoleArn": "arn:aws:iam::ACCOUNT:role/ecsTaskExecutionRole",
  "containerDefinitions": [{
    "name": "api",
    "image": "ECR_REGISTRY/medportal/backend:latest",
    "portMappings": [{ "containerPort": 4000 }],
    "secrets": [
      { "name": "JWT_ACCESS_SECRET",  "valueFrom": "arn:aws:secretsmanager:..." },
      { "name": "AES_ENCRYPTION_KEY", "valueFrom": "arn:aws:secretsmanager:..." }
    ],
    "logConfiguration": {
      "logDriver": "awslogs",
      "options": {
        "awslogs-group": "/ecs/medportal-api",
        "awslogs-region": "us-east-1",
        "awslogs-stream-prefix": "ecs"
      }
    },
    "healthCheck": {
      "command": ["CMD-SHELL", "curl -f http://localhost:4000/health || exit 1"],
      "interval": 30,
      "timeout": 5,
      "retries": 3
    }
  }]
}
```

### 7. ALB + HTTPS
```bash
# Create ALB, target group, HTTPS listener with ACM cert
# ALB Security Group: only allow 80/443 from internet
# ECS Security Group: only allow 4000/3000 from ALB
```

### 8. CloudWatch Alarms
```bash
# CPU, memory, error rate, DB connections, latency p99
aws cloudwatch put-metric-alarm \
  --alarm-name medportal-api-error-rate \
  --metric-name 5XXError \
  --namespace AWS/ApplicationELB \
  --statistic Sum \
  --period 300 \
  --threshold 10 \
  --comparison-operator GreaterThanThreshold \
  --alarm-actions arn:aws:sns:us-east-1:ACCOUNT:medportal-alerts
```

### 9. Enable CloudTrail for Additional Compliance
```bash
aws cloudtrail create-trail \
  --name medportal-trail \
  --s3-bucket-name medportal-cloudtrail-logs \
  --is-multi-region-trail \
  --enable-log-file-validation
```

## Production Checklist
- [ ] All secrets in AWS Secrets Manager (never in environment directly)
- [ ] RDS encryption at rest with KMS CMK
- [ ] Redis auth + TLS enabled
- [ ] ALB HTTPS with ACM certificate (TLS 1.2 minimum policy)
- [ ] Security groups: principle of least privilege
- [ ] VPC: RDS and Redis in private subnets only
- [ ] WAF on ALB: SQL injection, XSS, rate limiting
- [ ] CloudTrail enabled for all API calls
- [ ] RDS automated backups (30-day retention)
- [ ] RDS point-in-time recovery enabled
- [ ] CloudWatch alarms: CPU, memory, 5xx rate, DB connections
- [ ] ECS auto-scaling on CPU/memory
- [ ] Swagger UI disabled in production (env check in server.ts)
- [ ] `npm audit` passes with 0 high/critical vulnerabilities
- [ ] Penetration test completed before go-live
- [ ] BAA signed with AWS (HIPAA eligible services)
- [ ] Employee HIPAA training records on file
- [ ] Disaster recovery plan documented and tested
