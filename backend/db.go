package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

var errDatabaseNotConfigured = errors.New("DATABASE_URL is not configured")

func loadDotEnv(path string) error {
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}

		key, value, found := strings.Cut(line, "=")
		if !found {
			continue
		}
		key = strings.TrimSpace(strings.TrimPrefix(key, "export "))
		value = strings.Trim(strings.TrimSpace(value), "\"'")
		if key != "" {
			if _, exists := os.LookupEnv(key); !exists {
				_ = os.Setenv(key, value)
			}
		}
	}

	return scanner.Err()
}

func connectDatabase(ctx context.Context, connectionString string) (*pgxpool.Pool, error) {
	if connectionString == "" {
		return nil, errDatabaseNotConfigured
	}

	config, err := pgxpool.ParseConfig(connectionString)
	if err != nil {
		return nil, fmt.Errorf("parse database configuration: %w", err)
	}

	config.MaxConns = 10
	config.MinConns = 1
	config.MaxConnLifetime = 30 * time.Minute

	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		return nil, fmt.Errorf("create database pool: %w", err)
	}

	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}

	return pool, nil
}

func connectConfiguredDatabase(ctx context.Context) (*pgxpool.Pool, error) {
	return connectDatabase(ctx, os.Getenv("DATABASE_URL"))
}

// ensureGameOffersTable keeps the runtime schema migration independent from the archived seed code.
func ensureGameOffersTable(ctx context.Context, database *pgxpool.Pool) error {
	_, err := database.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS game_offers (
			offer_id BIGSERIAL PRIMARY KEY,
			game_id BIGINT NOT NULL,
			seller_name TEXT NOT NULL,
			game_key TEXT NOT NULL UNIQUE,
			game_platform TEXT NOT NULL,
			region TEXT NOT NULL,
			price NUMERIC(10,2) NOT NULL,
			seller_rating NUMERIC(2,1) NOT NULL,
			delivery TEXT NOT NULL,
			UNIQUE (game_id, seller_name)
		)`)
	if err != nil {
		return fmt.Errorf("create game_offers table: %w", err)
	}
	return nil
}
