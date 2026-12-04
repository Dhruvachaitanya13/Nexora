"""
Integration tests run against a real PostgreSQL (the models use JSONB, ARRAY, UUID).
Point POSTGRES_HOST / POSTGRES_PORT / POSTGRES_USER / POSTGRES_PASSWORD / POSTGRES_DB
at a throwaway database; they are skipped if none is reachable.
"""
import os

os.environ.setdefault("SECRET_KEY", "test-secret-key-not-for-production")
os.environ.setdefault("ENCRYPTION_KEY", "test-encryption-key")
os.environ.pop("OPENAI_API_KEY", None)
