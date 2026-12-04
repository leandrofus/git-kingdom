package config

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Port              string
	DBPath            string
	FrontendURL       string
	AllowedOrigins    []string
	SessionSecret     string
	TokenEncKey       [32]byte
	GitHubClientID    string
	GitHubClientSec   string
	GitHubCallbackURL string
	GitHubAPIToken    string
	SyncCooldown      time.Duration
	CacheTTL          time.Duration
	CookieSecure      bool
}

func Load() Config {
	secret := envOr("SESSION_SECRET", "dev-insecure-secret-change-in-production")
	var key [32]byte
	if rawHex := strings.TrimSpace(os.Getenv("TOKEN_ENCRYPTION_KEY_HEX")); rawHex != "" {
		if decoded, err := hex.DecodeString(rawHex); err == nil && len(decoded) == 32 {
			copy(key[:], decoded)
		} else {
			key = sha256.Sum256([]byte(rawHex))
		}
	} else {
		key = sha256.Sum256([]byte(secret))
	}

	frontendURL := envOr("FRONTEND_URL", "http://localhost:5173")
	originsRaw := envOr("ALLOWED_ORIGINS", frontendURL)
	var origins []string
	for _, o := range strings.Split(originsRaw, ",") {
		o = strings.TrimSpace(o)
		if o != "" {
			origins = append(origins, o)
		}
	}

	return Config{
		Port:              envOr("PORT", "8080"),
		DBPath:            envOr("DB_PATH", "./data/git-kingdoms.db"),
		FrontendURL:       frontendURL,
		AllowedOrigins:    origins,
		SessionSecret:     secret,
		TokenEncKey:       key,
		GitHubClientID:    strings.TrimSpace(os.Getenv("GITHUB_CLIENT_ID")),
		GitHubClientSec:   strings.TrimSpace(os.Getenv("GITHUB_CLIENT_SECRET")),
		GitHubCallbackURL: envOr("GITHUB_CALLBACK_URL", "http://localhost:8080/api/v1/auth/github/callback"),
		GitHubAPIToken:    strings.TrimSpace(os.Getenv("GITHUB_API_TOKEN")),
		SyncCooldown:      time.Duration(envInt("SYNC_COOLDOWN_SECONDS", 60)) * time.Second,
		CacheTTL:          time.Duration(envInt("CACHE_TTL_SECONDS", 900)) * time.Second,
		CookieSecure:      envBool("COOKIE_SECURE", false),
	}
}

func (c Config) OAuthEnabled() bool {
	return c.GitHubClientID != "" && c.GitHubClientSec != ""
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func envInt(key string, fallback int) int {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return fallback
	}
	return n
}

func envBool(key string, fallback bool) bool {
	v := strings.TrimSpace(strings.ToLower(os.Getenv(key)))
	if v == "" {
		return fallback
	}
	return v == "1" || v == "true" || v == "yes"
}
