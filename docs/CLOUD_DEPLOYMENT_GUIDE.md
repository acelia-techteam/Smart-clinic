# Smart Clinic OS — Cloud Deployment Guide & Infrastructure Sizing (AWS ap-south-1)

## 1. Architecture Overview (India Data Residency — Mumbai `ap-south-1`)

All clinical records, PostgreSQL backups, and S3 PHI object vaults MUST remain inside India (`ap-south-1`) to comply with the **Digital Personal Data Protection (DPDP) Act 2023** and **ABDM Health Data Management Policy**.

- **Reference IaC**: [deploy/aws/main.tf](file:///d:/clinicO/deploy/aws/main.tf)
- **Local Container Stack**: [deploy/docker-compose.yml](file:///d:/clinicO/deploy/docker-compose.yml) (not yet executed locally — see `EXTERNAL_BLOCKERS_REGISTER.md` regarding missing Docker/WSL2 on workstation).
- **Reverse Proxy & WebSocket Termination**: [deploy/nginx.conf](file:///d:/clinicO/deploy/nginx.conf)

### Topology

1. **Ingress & TLS**: Application Load Balancer (HTTPS 443 via ACM TLS 1.3) or Nginx ingress routing `/api/*` and `/socket.io/*` (sticky WebSockets + 60s idle upgrade timeout) to the Express API target group (`:5050`), and `/` to Next.js (`:3050`).
2. **Compute (ECS Fargate)**:
   - **API Service (`node src/server.js`)**: 2x `1 vCPU / 2 GB` tasks across `ap-south-1a` and `ap-south-1b` (`NODE_ENV=production`, `IS_DEMO_ENV=false`, `PRODUCTION_REQUIRE_ESIGN=true`).
   - **Web Service (`next start -p 3050`)**: 2x `0.5 vCPU / 1 GB` tasks.
   - **Worker Service (`bullmq`)**: Dedicated BullMQ consumer instances backed by ElastiCache Redis for SMS/WhatsApp reminders, PDF/FHIR async exports, and dead-letter replay.
3. **Database Layer**:
   - **Amazon RDS for PostgreSQL (Multi-AZ)** with `rds.force_ssl=1`, KMS CMK encryption, 14-day PITR automated backups, plus least-privilege `scos_app` (`NOBYPASSRLS`) runtime credentials vs `scos_owner` migration credentials.
   - **Connection Pooling**: For workloads above ~50 concurrently active clinics (observed during `load_sustained_tiers.mjs` benchmark where `PG_POOL_MAX=25` queued 15 requests at 100 clinics and 39 requests at 500 clinics), enable **RDS Proxy** or **PgBouncer** (`pool_mode = transaction`) between ECS API pods and PostgreSQL.
4. **Cache & Real-Time State**:
   - **Amazon ElastiCache for Redis** (Multi-AZ replication group with in-transit TLS + at-rest KMS encryption) hosting `@socket.io/redis-adapter`, BullMQ queues, distributed slot/token locks (`SET NX PX`), and Google Maps quota counters (PHI keys explicitly rejected by `redisService.js`).
5. **Object Storage**:
   - **Private S3 PHI Vault** (`SSE-KMS`, versioning enabled, all public access blocked) for clinical uploads, signed prescriptions, and `pg_dump`/WAL archives via KMS-encrypted signed URLs.

## 2. Production Provisioning Steps

1. Initialize and review Terraform plan (`deploy/aws/main.tf`):
   ```powershell
   cd deploy/aws
   terraform init
   terraform plan -var="environment=production"
   ```
   > **Note**: Terraform is not installed/applied in this workspace; treat `deploy/aws/main.tf` as validated syntax/architecture reference pending AWS account provisioning and `terraform apply`.
2. Populate AWS Secrets Manager secret `scos/production/runtime-env` with real non-demo secrets:
   - `DATABASE_URL` (`scos_app` least-privilege PostgreSQL URI with `?sslmode=require`)
   - `PG_MIGRATE_URL` (`scos_owner` URI for CI migration jobs only)
   - `REDIS_URL` (`rediss://...`)
   - `JWT_SECRET`, `JWT_REFRESH_SECRET`, `QR_SIGNING_SECRET`, `FILE_SIGNING_SECRET` (>= 32-byte random CSPRNG hex)
   - Authorized third-party credentials: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `GOOGLE_MAPS_API_KEY`, `MSG91_*` / `GUPSHUP_*`, `FCM_SERVICE_ACCOUNT_JSON`, `ABDM_*`, `AADHAAR_ESIGN_*`, `TURN_*`.
3. Run database migrations as a pre-deploy CI job before ECS rolling update:
   ```powershell
   node server/src/db/migrate.js
   ```
4. Verify `/api/v1/health`, `/metrics`, Prometheus scrape (`deploy/prometheus.yml`), Alertmanager rules (`deploy/alerts.yml`), and Grafana dashboard (`deploy/grafana_dashboard.json`).

## 3. Estimated Monthly AWS Mumbai (`ap-south-1`) Infrastructure Cost

*Indicative on-demand USD/INR estimates for ~50–100 active clinics (~10–25k OPD visits/month); does not include external SMS/WhatsApp per-message charges or Razorpay TDR.*

| AWS Service | Spec (Pilot: 10–50 Clinics) | Monthly Est. (Pilot) | Spec (Scale: 100–500 Clinics) | Monthly Est. (Scale) |
|---|---|---|---|---|
| **RDS PostgreSQL** | Single-AZ `db.t4g.small` (50 GB gp3) | ~\$32 (₹2,750) | Multi-AZ `db.t4g.medium` (200 GB gp3) + RDS Proxy | ~\$145 (₹12,500) |
| **ElastiCache Redis** | 1x `cache.t4g.micro` | ~\$13 (₹1,120) | 2-node Multi-AZ `cache.t4g.small` | ~\$54 (₹4,650) |
| **ECS Fargate (API + Web)** | 2x `0.5 vCPU / 1 GB` | ~\$36 (₹3,100) | 4x `1 vCPU / 2 GB` | ~\$145 (₹12,500) |
| **ALB + NAT Gateway + Data** | 1x ALB + 1x NAT GW | ~\$55 (₹4,730) | 1x ALB + 2x NAT GW | ~\$95 (₹8,170) |
| **S3 PHI Vault + KMS + CW** | 50 GB + logs | ~\$12 (₹1,030) | 250 GB + backups + metrics | ~\$35 (₹3,010) |
| **Total Infrastructure** | **Pilot Cluster** | **~\$148/mo (~₹12,730)** | **Production Multi-AZ** | **~\$474/mo (~₹40,830)** |
