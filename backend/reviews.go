package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type gameReviewResponse struct {
	ReviewID  int64     `json:"review_id"`
	GameID    int64     `json:"game_id"`
	Username  string    `json:"username"`
	Rating    int       `json:"rating"`
	Text      string    `json:"text"`
	CreatedAt time.Time `json:"created_at"`
}

type gameReviewRequest struct {
	CustomerID int64  `json:"customer_id"`
	Password   string `json:"password"`
	Rating     int    `json:"rating"`
	Text       string `json:"text"`
}

func ensureReviewTable(ctx context.Context, database *pgxpool.Pool) error {
	_, err := database.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS game_reviews (
			review_id BIGSERIAL PRIMARY KEY,
			game_id BIGINT NOT NULL,
			customer_id BIGINT NOT NULL,
			rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
			review_text TEXT NOT NULL,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			UNIQUE (game_id, customer_id)
		)`)
	return err
}

func gameReviewsHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}
		gameID, err := strconv.ParseInt(request.PathValue("id"), 10, 64)
		if err != nil || gameID == 0 {
			http.Error(writer, "invalid game id", http.StatusBadRequest)
			return
		}
		if err := ensureReviewTable(request.Context(), database); err != nil {
			http.Error(writer, "could not prepare reviews", http.StatusInternalServerError)
			return
		}
		rows, err := database.Query(request.Context(), `SELECT r.review_id, r.game_id, c.username, r.rating, r.review_text, r.created_at FROM game_reviews r JOIN customer_info c ON c.customer_id = r.customer_id WHERE r.game_id = $1 ORDER BY r.created_at DESC`, gameID)
		if err != nil {
			http.Error(writer, "could not load reviews", http.StatusInternalServerError)
			return
		}
		defer rows.Close()
		reviews := make([]gameReviewResponse, 0)
		for rows.Next() {
			var review gameReviewResponse
			if err := rows.Scan(&review.ReviewID, &review.GameID, &review.Username, &review.Rating, &review.Text, &review.CreatedAt); err != nil {
				http.Error(writer, "could not read reviews", http.StatusInternalServerError)
				return
			}
			reviews = append(reviews, review)
		}
		if err := rows.Err(); err != nil {
			http.Error(writer, "could not read reviews", http.StatusInternalServerError)
			return
		}
		writeJSON(writer, reviews)
	}
}

func createGameReviewHandler(database *pgxpool.Pool) http.HandlerFunc {
	return func(writer http.ResponseWriter, request *http.Request) {
		if database == nil {
			databaseUnavailable(writer)
			return
		}
		gameID, err := strconv.ParseInt(request.PathValue("id"), 10, 64)
		if err != nil || gameID == 0 {
			http.Error(writer, "invalid game id", http.StatusBadRequest)
			return
		}
		var input gameReviewRequest
		if err := json.NewDecoder(request.Body).Decode(&input); err != nil {
			http.Error(writer, "invalid review", http.StatusBadRequest)
			return
		}
		input.Text = strings.TrimSpace(input.Text)
		if input.CustomerID == 0 || input.Rating < 1 || input.Rating > 5 || len(input.Text) < 10 || len(input.Text) > 2000 {
			http.Error(writer, "a rating and a review between 10 and 2000 characters are required", http.StatusBadRequest)
			return
		}
		if err := verifyCustomer(database, input.CustomerID, input.Password); err != nil {
			http.Error(writer, "identity verification failed", http.StatusUnauthorized)
			return
		}
		if err := ensureReviewTable(request.Context(), database); err != nil {
			http.Error(writer, "could not prepare reviews", http.StatusInternalServerError)
			return
		}
		var review gameReviewResponse
		err = database.QueryRow(request.Context(), `INSERT INTO game_reviews (game_id, customer_id, rating, review_text) SELECT $1, $2, $3, $4 WHERE EXISTS (SELECT 1 FROM game_info WHERE game_id = $1) RETURNING review_id, game_id, rating, review_text, created_at`, gameID, input.CustomerID, input.Rating, input.Text).Scan(&review.ReviewID, &review.GameID, &review.Rating, &review.Text, &review.CreatedAt)
		if errors.Is(err, pgx.ErrNoRows) {
			http.Error(writer, "game was not found", http.StatusNotFound)
			return
		}
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "unique") {
				http.Error(writer, "you have already reviewed this game", http.StatusConflict)
				return
			}
			http.Error(writer, "could not save review", http.StatusInternalServerError)
			return
		}
		if err := database.QueryRow(request.Context(), "SELECT username FROM customer_info WHERE customer_id = $1", input.CustomerID).Scan(&review.Username); err != nil {
			http.Error(writer, "could not load reviewer", http.StatusInternalServerError)
			return
		}
		writeJSON(writer, review)
	}
}
