package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type healthResponse struct {
	Status  string `json:"status"`
	Service string `json:"service"`
}

func main() {
	loadEnvironmentFiles()

	var database *pgxpool.Pool
	if databaseURLConfigured() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		var err error
		database, err = connectConfiguredDatabase(ctx)
		cancel()
		if err != nil {
			log.Fatalf("database connection failed: %v", err)
		}
		defer database.Close()
		log.Printf("PostgreSQL connection established")
		if err := ensureGameOffersTable(context.Background(), database); err != nil {
			log.Fatalf("offers table migration failed: %v", err)
		}
		if err := ensureReviewTable(context.Background(), database); err != nil {
			log.Fatalf("reviews table migration failed: %v", err)
		}
	} else {
		if strings.EqualFold(os.Getenv("REQUIRE_DATABASE"), "true") {
			log.Fatal("DATABASE_URL is required when REQUIRE_DATABASE=true")
		}
		log.Printf("PostgreSQL disabled: set DATABASE_URL to enable it")
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", healthHandler)
	mux.HandleFunc("GET /api/db/health", databaseHealthHandler(database))
	mux.HandleFunc("GET /api/customers", customersHandler(database))
	mux.HandleFunc("GET /api/games", gamesHandler(database))
	mux.HandleFunc("GET /api/games/{id}/offers", gameOffersHandler(database))
	mux.HandleFunc("GET /api/games/{id}/reviews", gameReviewsHandler(database))
	mux.HandleFunc("POST /api/games/{id}/reviews", createGameReviewHandler(database))
	mux.HandleFunc("POST /api/auth/register", registerHandler(database))
	mux.HandleFunc("POST /api/auth/login", loginHandler(database))
	mux.HandleFunc("POST /api/profile/update", profileUpdateHandler(database))
	mux.HandleFunc("POST /api/profile/password", passwordUpdateHandler(database))
	mux.HandleFunc("POST /api/profile/email", emailUpdateHandler(database))
	mux.HandleFunc("POST /api/orders", createOrderHandler(database))
	mux.HandleFunc("POST /api/orders/history", orderHistoryHandler(database))
	mux.HandleFunc("POST /api/orders/reveal-key", revealKeyHandler(database))

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	server := &http.Server{
		Addr:    ":" + port,
		Handler: loggingMiddleware(mux),
	}

	log.Printf("API listening on http://localhost%s", server.Addr)
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatal(err)
	}
}

func loadEnvironmentFiles() {
	for _, path := range []string{".env", "backend/.env"} {
		if err := loadDotEnv(path); err != nil && !os.IsNotExist(err) {
			log.Printf("could not load %s: %v", path, err)
		}
	}
}

func databaseURLConfigured() bool {
	return os.Getenv("DATABASE_URL") != ""
}

func databaseHealthHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set("Content-Type", "application/json")
		if database == nil {
			writer.WriteHeader(http.StatusServiceUnavailable)
			_ = json.NewEncoder(writer).Encode(map[string]string{
				"status":  "unavailable",
				"message": "DATABASE_URL is not configured",
			})
			return
		}

		ctx, cancel := context.WithTimeout(request.Context(), 2*time.Second)
		defer cancel()
		if err := database.Ping(ctx); err != nil {
			writer.WriteHeader(http.StatusServiceUnavailable)
			_ = json.NewEncoder(writer).Encode(map[string]string{"status": "unavailable"})
			return
		}

		_ = json.NewEncoder(writer).Encode(map[string]string{"status": "ok"})
	}
}

func healthHandler(writer http.ResponseWriter, _ *http.Request) {
	writer.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(writer).Encode(healthResponse{Status: "ok", Service: "backend"})
}

func loggingMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		log.Printf("%s %s", request.Method, request.URL.Path)
		next.ServeHTTP(writer, request)
	})
}
