// tests/setup.ts — set env before any module import resolves env.ts
process.env.NODE_ENV             = "test";
process.env.PORT                 = "4001";
process.env.DATABASE_URL         = "postgres://test:test@localhost:5432/medportal_test";
process.env.REDIS_URL            = "redis://localhost:6379";
process.env.JWT_ACCESS_SECRET    = "test_access_secret_must_be_32_chars_!";
process.env.JWT_REFRESH_SECRET   = "test_refresh_secret_must_be_32_chars!";
process.env.JWT_ACCESS_EXPIRES   = "15m";
process.env.JWT_REFRESH_EXPIRES  = "7d";
process.env.AES_ENCRYPTION_KEY   = "test_key_32_bytes_long_exactly!!";
process.env.SMTP_HOST            = "localhost";
process.env.SMTP_PORT            = "1025";
process.env.FRONTEND_URL         = "http://localhost:3000";
process.env.BCRYPT_ROUNDS        = "4"; // faster for tests
